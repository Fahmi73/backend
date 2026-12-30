import { PoolConnection, ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { pool, withTransaction } from '../../config/db';
import { AppError } from '../../utils/errors';
import { generateDocNo, parsePagination, todayDateString } from '../../utils/response';
import {
  CreateAdjustmentInput,
  CreateOpnameInput,
  CreateReceiptInput,
  CreateTransferInput,
} from './stock.schema';

// ============================================================================
// P0: Stock Overview, Alerts, Batches, Expiring & Receipts
// ============================================================================

export async function getStockSummary(query: Record<string, unknown>) {
  const { page, limit, offset } = parsePagination(query);
  const warehouseId = query.warehouse_id ? Number(query.warehouse_id) : undefined;
  const status = typeof query.status === 'string' ? query.status.trim().toUpperCase() : undefined;
  const categoryId = query.category_id ? Number(query.category_id) : undefined;
  const search = typeof query.search === 'string' ? query.search.trim() : undefined;

  if (warehouseId && Number.isFinite(warehouseId) && warehouseId > 0) {
    const conditions: string[] = [];
    const params: unknown[] = [warehouseId];

    if (categoryId && Number.isFinite(categoryId)) {
      conditions.push('i.category_id = ?');
      params.push(categoryId);
    }
    if (search) {
      const like = `%${search}%`;
      conditions.push('(i.code LIKE ? OR i.name LIKE ?)');
      params.push(like, like);
    }
    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
    const havingClause = status && ['LOW', 'OVER', 'OK'].includes(status) ? 'HAVING stock_status = ?' : '';
    const havingParams = havingClause ? [status] : [];

    const baseSelect = `
      SELECT
        i.id AS item_id,
        i.code,
        i.name,
        i.category_id,
        c.name AS category_name,
        i.base_unit_id,
        u.code AS base_unit_code,
        i.min_stock,
        i.max_stock,
        COALESCE(SUM(sb.qty), 0) AS total_qty,
        COALESCE(SUM(CASE WHEN ib.expiry_date IS NULL OR ib.expiry_date > CURDATE() THEN sb.qty ELSE 0 END), 0) AS sellable_qty,
        COALESCE(SUM(sb.reserved_qty), 0) AS reserved_qty,
        COALESCE(SUM(CASE WHEN ib.expiry_date IS NULL OR ib.expiry_date > CURDATE() THEN (sb.qty - sb.reserved_qty) ELSE 0 END), 0) AS available_qty,
        COALESCE(SUM(CASE WHEN ib.expiry_date IS NOT NULL AND ib.expiry_date <= CURDATE() THEN sb.qty ELSE 0 END), 0) AS expired_qty,
        CASE
          WHEN COALESCE(SUM(CASE WHEN ib.expiry_date IS NULL OR ib.expiry_date > CURDATE() THEN (sb.qty - sb.reserved_qty) ELSE 0 END), 0) <= i.min_stock THEN 'LOW'
          WHEN i.max_stock > 0 AND COALESCE(SUM(sb.qty), 0) > i.max_stock THEN 'OVER'
          ELSE 'OK'
        END AS stock_status
      FROM items i
      JOIN categories c ON c.id = i.category_id
      JOIN units u ON u.id = i.base_unit_id
      LEFT JOIN item_batches ib ON ib.item_id = i.id
      LEFT JOIN stock_balances sb ON sb.batch_id = ib.id AND sb.warehouse_id = ?
      ${whereClause}
      GROUP BY i.id, i.code, i.name, i.category_id, c.name, i.base_unit_id, u.code, i.min_stock, i.max_stock
      ${havingClause}
    `;

    const [countRows] = await pool.query<RowDataPacket[]>(
      `SELECT COUNT(*) AS total FROM (${baseSelect}) t`,
      [...params, ...havingParams]
    );
    const total = Number(countRows[0]?.total ?? 0);

    const [rows] = await pool.query<RowDataPacket[]>(
      `${baseSelect} ORDER BY i.name ASC LIMIT ? OFFSET ?`,
      [...params, ...havingParams, limit, offset]
    );

    return {
      items: rows.map((r) => ({ ...r, warehouse_id: warehouseId })),
      meta: { page, limit, total },
    };
  }

  const conditions: string[] = [];
  const params: unknown[] = [];
  if (status && ['LOW', 'OVER', 'OK'].includes(status)) {
    conditions.push('vs.stock_status = ?');
    params.push(status);
  }
  if (categoryId && Number.isFinite(categoryId)) {
    conditions.push('vs.category_id = ?');
    params.push(categoryId);
  }
  if (search) {
    const like = `%${search}%`;
    conditions.push('(vs.code LIKE ? OR vs.name LIKE ?)');
    params.push(like, like);
  }
  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const [countRows] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS total FROM v_stock vs ${whereClause}`,
    params
  );
  const total = Number(countRows[0]?.total ?? 0);

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT vs.* FROM v_stock vs ${whereClause} ORDER BY vs.name ASC LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return { items: rows, meta: { page, limit, total } };
}

export async function listBatches(query: Record<string, unknown>) {
  const { page, limit, offset } = parsePagination(query);
  const conditions: string[] = [];
  const params: unknown[] = [];

  const includeZero =
    query.include_zero === 'true' || query.include_zero === true || query.include_zero === '1';
  if (!includeZero) {
    conditions.push('COALESCE(sb.qty, 0) > 0');
  }

  if (query.item_id) {
    conditions.push('ib.item_id = ?');
    params.push(Number(query.item_id));
  }
  if (query.warehouse_id) {
    conditions.push('sb.warehouse_id = ?');
    params.push(Number(query.warehouse_id));
  }
  if (query.expiring_days !== undefined && query.expiring_days !== '') {
    const days = Number(query.expiring_days);
    if (Number.isFinite(days)) {
      conditions.push('ib.expiry_date IS NOT NULL AND DATEDIFF(ib.expiry_date, CURDATE()) <= ?');
      params.push(days);
    }
  }
  if (typeof query.search === 'string' && query.search.trim()) {
    const like = `%${query.search.trim()}%`;
    conditions.push('(i.code LIKE ? OR i.name LIKE ? OR ib.batch_no LIKE ?)');
    params.push(like, like, like);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const [countRows] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS total
     FROM item_batches ib
     JOIN items i ON i.id = ib.item_id
     LEFT JOIN stock_balances sb ON sb.batch_id = ib.id
     LEFT JOIN warehouses w ON w.id = sb.warehouse_id
     ${whereClause}`,
    params
  );
  const total = Number(countRows[0]?.total ?? 0);

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT ib.id AS batch_id, ib.item_id, i.code AS item_code, i.name AS item_name,
            u.code AS base_unit_code, ib.batch_no, ib.expiry_date,
            CASE WHEN ib.expiry_date IS NULL THEN NULL ELSE DATEDIFF(ib.expiry_date, CURDATE()) END AS days_to_expiry,
            ib.buy_price, sb.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
            COALESCE(sb.qty, 0) AS qty,
            COALESCE(sb.reserved_qty, 0) AS reserved_qty,
            COALESCE(sb.qty - sb.reserved_qty, 0) AS available_qty,
            CASE
              WHEN ib.expiry_date IS NULL THEN 'NO_EXPIRY'
              WHEN ib.expiry_date <= CURDATE() THEN 'EXPIRED'
              WHEN DATEDIFF(ib.expiry_date, CURDATE()) <= 90 THEN 'EXPIRING_SOON'
              ELSE 'VALID'
            END AS expiry_status
     FROM item_batches ib
     JOIN items i ON i.id = ib.item_id
     JOIN units u ON u.id = i.base_unit_id
     LEFT JOIN stock_balances sb ON sb.batch_id = ib.id
     LEFT JOIN warehouses w ON w.id = sb.warehouse_id
     ${whereClause}
     ORDER BY (ib.expiry_date IS NULL) ASC, ib.expiry_date ASC, ib.id ASC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return { items: rows, meta: { page, limit, total } };
}

async function getDefaultExpiryAlertDays(): Promise<number> {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT setting_value FROM app_settings WHERE setting_key = 'expiry_alert_days' LIMIT 1`
  );
  const parsed = Number(rows[0]?.setting_value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 90;
}

export async function listExpiringBatches(query: Record<string, unknown>) {
  const { page, limit, offset } = parsePagination(query);
  const rawDays = query.days ?? query.expiring_days;
  const days =
    rawDays !== undefined && rawDays !== '' && Number.isFinite(Number(rawDays))
      ? Number(rawDays)
      : await getDefaultExpiryAlertDays();

  const includeExpired =
    query.include_expired === undefined ||
    query.include_expired === 'true' ||
    query.include_expired === true ||
    query.include_expired === '1';

  const conditions: string[] = ['days_to_expiry <= ?'];
  const params: unknown[] = [days];

  if (!includeExpired) {
    conditions.push('days_to_expiry > 0');
  }
  if (query.warehouse_id) {
    conditions.push('warehouse_id = ?');
    params.push(Number(query.warehouse_id));
  }
  if (query.item_id) {
    conditions.push('item_id = ?');
    params.push(Number(query.item_id));
  }

  const whereClause = `WHERE ${conditions.join(' AND ')}`;

  const [countRows] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS total FROM v_expiring_batches ${whereClause}`,
    params
  );
  const total = Number(countRows[0]?.total ?? 0);

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT batch_id, item_id, item_code, item_name, batch_no, expiry_date, days_to_expiry,
            warehouse_id, warehouse_code, warehouse_name, qty, reserved_qty, available_qty,
            CASE
              WHEN days_to_expiry <= 0 THEN 'EXPIRED'
              ELSE 'EXPIRING_SOON'
            END AS expiry_status
     FROM v_expiring_batches
     ${whereClause}
     ORDER BY expiry_date ASC, batch_id ASC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return {
    items: rows,
    alert_days: days,
    meta: { page, limit, total },
  };
}

async function fetchReceiptDetail(conn: PoolConnection | typeof pool, receiptId: number) {
  const [headers] = await conn.query<RowDataPacket[]>(
    `SELECT sr.id, sr.receipt_no, sr.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
            sr.supplier_name, sr.receipt_date, sr.notes, sr.idempotency_key,
            sr.created_by, u.full_name AS created_by_name, sr.created_at
     FROM stock_receipts sr
     JOIN warehouses w ON w.id = sr.warehouse_id
     JOIN users u ON u.id = sr.created_by
     WHERE sr.id = ?
     LIMIT 1`,
    [receiptId]
  );
  if (headers.length === 0) {
    throw AppError.notFound('Stock receipt not found', 'RECEIPT_NOT_FOUND');
  }

  const [items] = await conn.query<RowDataPacket[]>(
    `SELECT sri.id, sri.item_id, i.code AS item_code, i.name AS item_name,
            sri.batch_id, ib.batch_no, ib.expiry_date,
            sri.item_unit_id, un.code AS unit_code,
            sri.qty, sri.qty_base, sri.buy_price
     FROM stock_receipt_items sri
     JOIN items i ON i.id = sri.item_id
     JOIN item_batches ib ON ib.id = sri.batch_id
     LEFT JOIN item_units iu ON iu.id = sri.item_unit_id
     LEFT JOIN units un ON un.id = iu.unit_id
     WHERE sri.receipt_id = ?
     ORDER BY sri.id ASC`,
    [receiptId]
  );

  return { ...headers[0], items };
}

export async function listReceipts(query: Record<string, unknown>) {
  const { page, limit, offset } = parsePagination(query);
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (query.warehouse_id) {
    conditions.push('sr.warehouse_id = ?');
    params.push(Number(query.warehouse_id));
  }
  if (typeof query.search === 'string' && query.search.trim()) {
    const like = `%${query.search.trim()}%`;
    conditions.push('(sr.receipt_no LIKE ? OR sr.supplier_name LIKE ?)');
    params.push(like, like);
  }
  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const [countRows] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS total FROM stock_receipts sr ${whereClause}`,
    params
  );
  const total = Number(countRows[0]?.total ?? 0);

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT sr.id, sr.receipt_no, sr.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
            sr.supplier_name, sr.receipt_date, sr.notes, sr.idempotency_key,
            sr.created_by, u.full_name AS created_by_name, sr.created_at,
            COUNT(sri.id) AS line_count,
            COALESCE(SUM(sri.qty_base), 0) AS total_qty_base
     FROM stock_receipts sr
     JOIN warehouses w ON w.id = sr.warehouse_id
     JOIN users u ON u.id = sr.created_by
     LEFT JOIN stock_receipt_items sri ON sri.receipt_id = sr.id
     ${whereClause}
     GROUP BY sr.id, w.code, w.name, u.full_name
     ORDER BY sr.created_at DESC, sr.id DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return { items: rows, meta: { page, limit, total } };
}

export async function getReceiptById(id: number) {
  return fetchReceiptDetail(pool, id);
}

export async function createReceipt(input: CreateReceiptInput, userId: number) {
  return withTransaction(async (conn) => {
    if (input.idempotency_key) {
      const [existing] = await conn.query<RowDataPacket[]>(
        `SELECT id FROM stock_receipts WHERE idempotency_key = ? LIMIT 1`,
        [input.idempotency_key]
      );
      if (existing.length > 0) {
        const receipt = await fetchReceiptDetail(conn, Number(existing[0].id));
        return { receipt, idempotent: true };
      }
    }

    const [whRows] = await conn.query<RowDataPacket[]>(
      `SELECT id, is_active FROM warehouses WHERE id = ? LIMIT 1`,
      [input.warehouse_id]
    );
    if (whRows.length === 0) {
      throw AppError.notFound('Warehouse not found', 'WAREHOUSE_NOT_FOUND');
    }
    if (!Boolean(whRows[0].is_active)) {
      throw AppError.badRequest('Target warehouse is inactive', 'WAREHOUSE_INACTIVE');
    }

    const receiptNo = generateDocNo('RCP');
    const receiptDate = input.receipt_date ?? todayDateString();

    const [receiptRes] = await conn.query<ResultSetHeader>(
      `INSERT INTO stock_receipts
       (receipt_no, warehouse_id, supplier_name, receipt_date, notes, idempotency_key, created_by)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        receiptNo,
        input.warehouse_id,
        input.supplier_name,
        receiptDate,
        input.notes ?? null,
        input.idempotency_key ?? null,
        userId,
      ]
    );
    const receiptId = receiptRes.insertId;

    for (const line of input.items) {
      const [itemRows] = await conn.query<RowDataPacket[]>(
        `SELECT id FROM items WHERE id = ? LIMIT 1`,
        [line.item_id]
      );
      if (itemRows.length === 0) {
        throw AppError.notFound(`Item ID ${line.item_id} not found`, 'ITEM_NOT_FOUND');
      }

      let qtyBase = line.qty;
      if (line.item_unit_id) {
        const [iuRows] = await conn.query<RowDataPacket[]>(
          `SELECT id, item_id, qty_in_base FROM item_units WHERE id = ? LIMIT 1`,
          [line.item_unit_id]
        );
        if (iuRows.length === 0 || Number(iuRows[0].item_id) !== line.item_id) {
          throw AppError.badRequest(
            `item_unit_id ${line.item_unit_id} does not belong to item_id ${line.item_id}`,
            'INVALID_ITEM_UNIT'
          );
        }
        qtyBase = line.qty * Number(iuRows[0].qty_in_base);
      }

      // Find or create item_batches row for (item_id, batch_no)
      const [batchRows] = await conn.query<RowDataPacket[]>(
        `SELECT id, expiry_date FROM item_batches WHERE item_id = ? AND batch_no = ? FOR UPDATE`,
        [line.item_id, line.batch_no]
      );

      let batchId: number;
      if (batchRows.length > 0) {
        batchId = Number(batchRows[0].id);
        const existingExpiry = batchRows[0].expiry_date as string | null;
        if (line.expiry_date && existingExpiry && existingExpiry !== line.expiry_date) {
          throw AppError.conflict(
            `Batch '${line.batch_no}' already exists with expiry_date ${existingExpiry} (received ${line.expiry_date})`,
            'BATCH_EXPIRY_MISMATCH'
          );
        }
        if (line.expiry_date && !existingExpiry) {
          await conn.query(`UPDATE item_batches SET expiry_date = ? WHERE id = ?`, [
            line.expiry_date,
            batchId,
          ]);
        }
      } else {
        const [batchRes] = await conn.query<ResultSetHeader>(
          `INSERT INTO item_batches (item_id, batch_no, expiry_date, buy_price)
           VALUES (?, ?, ?, ?)`,
          [line.item_id, line.batch_no, line.expiry_date ?? null, line.buy_price]
        );
        batchId = batchRes.insertId;
      }

      await conn.query(
        `INSERT INTO stock_receipt_items
         (receipt_id, item_id, batch_id, item_unit_id, qty, qty_base, buy_price)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [
          receiptId,
          line.item_id,
          batchId,
          line.item_unit_id ?? null,
          line.qty,
          qtyBase,
          line.buy_price,
        ]
      );

      // IMPORTANT: Never UPDATE stock_balances.qty directly; trg_stock_movement updates it
      await conn.query(
        `INSERT INTO stock_movements
         (warehouse_id, batch_id, movement_type, qty_change, ref_type, ref_id, notes, created_by)
         VALUES (?, ?, 'receipt', ?, 'stock_receipt', ?, ?, ?)`,
        [
          input.warehouse_id,
          batchId,
          qtyBase,
          receiptId,
          input.notes ?? `Receipt ${receiptNo} from ${input.supplier_name}`,
          userId,
        ]
      );
    }

    const receipt = await fetchReceiptDetail(conn, receiptId);
    return { receipt, idempotent: false };
  });
}

// ============================================================================
// P1: Stock Transfers (Atomic -qty and +qty with FOR UPDATE)
// ============================================================================

async function fetchTransferDetail(conn: PoolConnection | typeof pool, transferId: number) {
  const [headers] = await conn.query<RowDataPacket[]>(
    `SELECT st.id, st.transfer_no,
            st.from_warehouse_id, fw.code AS from_warehouse_code, fw.name AS from_warehouse_name,
            st.to_warehouse_id, tw.code AS to_warehouse_code, tw.name AS to_warehouse_name,
            st.transfer_date, st.status, st.notes, st.idempotency_key,
            st.created_by, u.full_name AS created_by_name, st.created_at
     FROM stock_transfers st
     JOIN warehouses fw ON fw.id = st.from_warehouse_id
     JOIN warehouses tw ON tw.id = st.to_warehouse_id
     JOIN users u ON u.id = st.created_by
     WHERE st.id = ?
     LIMIT 1`,
    [transferId]
  );
  if (headers.length === 0) {
    throw AppError.notFound('Stock transfer not found', 'TRANSFER_NOT_FOUND');
  }

  const [items] = await conn.query<RowDataPacket[]>(
    `SELECT sti.id, sti.batch_id, ib.batch_no, ib.expiry_date,
            ib.item_id, i.code AS item_code, i.name AS item_name, sti.qty_base
     FROM stock_transfer_items sti
     JOIN item_batches ib ON ib.id = sti.batch_id
     JOIN items i ON i.id = ib.item_id
     WHERE sti.transfer_id = ?
     ORDER BY sti.id ASC`,
    [transferId]
  );

  return { ...headers[0], items };
}

export async function listTransfers(query: Record<string, unknown>) {
  const { page, limit, offset } = parsePagination(query);
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (query.from_warehouse_id) {
    conditions.push('st.from_warehouse_id = ?');
    params.push(Number(query.from_warehouse_id));
  }
  if (query.to_warehouse_id) {
    conditions.push('st.to_warehouse_id = ?');
    params.push(Number(query.to_warehouse_id));
  }
  if (query.warehouse_id) {
    const wh = Number(query.warehouse_id);
    conditions.push('(st.from_warehouse_id = ? OR st.to_warehouse_id = ?)');
    params.push(wh, wh);
  }
  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const [countRows] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS total FROM stock_transfers st ${whereClause}`,
    params
  );
  const total = Number(countRows[0]?.total ?? 0);

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT st.id, st.transfer_no,
            st.from_warehouse_id, fw.code AS from_warehouse_code, fw.name AS from_warehouse_name,
            st.to_warehouse_id, tw.code AS to_warehouse_code, tw.name AS to_warehouse_name,
            st.transfer_date, st.status, st.notes, st.idempotency_key,
            st.created_by, u.full_name AS created_by_name, st.created_at,
            COUNT(sti.id) AS line_count,
            COALESCE(SUM(sti.qty_base), 0) AS total_qty_base
     FROM stock_transfers st
     JOIN warehouses fw ON fw.id = st.from_warehouse_id
     JOIN warehouses tw ON tw.id = st.to_warehouse_id
     JOIN users u ON u.id = st.created_by
     LEFT JOIN stock_transfer_items sti ON sti.transfer_id = st.id
     ${whereClause}
     GROUP BY st.id, fw.code, fw.name, tw.code, tw.name, u.full_name
     ORDER BY st.created_at DESC, st.id DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return { items: rows, meta: { page, limit, total } };
}

export async function getTransferById(id: number) {
  return fetchTransferDetail(pool, id);
}

export async function createTransfer(input: CreateTransferInput, userId: number) {
  return withTransaction(async (conn) => {
    if (input.idempotency_key) {
      const [existing] = await conn.query<RowDataPacket[]>(
        `SELECT id FROM stock_transfers WHERE idempotency_key = ? LIMIT 1`,
        [input.idempotency_key]
      );
      if (existing.length > 0) {
        const transfer = await fetchTransferDetail(conn, Number(existing[0].id));
        return { transfer, idempotent: true };
      }
    }

    const [whRows] = await conn.query<RowDataPacket[]>(
      `SELECT id, is_active FROM warehouses WHERE id IN (?, ?)`,
      [input.from_warehouse_id, input.to_warehouse_id]
    );
    if (whRows.length < 2) {
      throw AppError.notFound('One or both warehouses not found', 'WAREHOUSE_NOT_FOUND');
    }
    for (const wh of whRows) {
      if (!Boolean(wh.is_active)) {
        throw AppError.badRequest(`Warehouse ID ${wh.id} is inactive`, 'WAREHOUSE_INACTIVE');
      }
    }

    // Aggregate quantities per batch_id and lock in deterministic order to avoid deadlocks
    const qtyByBatch = new Map<number, number>();
    for (const item of input.items) {
      qtyByBatch.set(item.batch_id, (qtyByBatch.get(item.batch_id) ?? 0) + item.qty_base);
    }
    const sortedBatchIds = Array.from(qtyByBatch.keys()).sort((a, b) => a - b);

    const placeholders = sortedBatchIds.map(() => '?').join(',');
    const [lockedRows] = await conn.query<RowDataPacket[]>(
      `SELECT warehouse_id, batch_id, qty, reserved_qty
       FROM stock_balances
       WHERE warehouse_id = ? AND batch_id IN (${placeholders})
       ORDER BY warehouse_id ASC, batch_id ASC
       FOR UPDATE`,
      [input.from_warehouse_id, ...sortedBatchIds]
    );

    const lockedMap = new Map<number, { qty: number; reserved_qty: number }>();
    for (const row of lockedRows) {
      lockedMap.set(Number(row.batch_id), {
        qty: Number(row.qty),
        reserved_qty: Number(row.reserved_qty),
      });
    }

    for (const batchId of sortedBatchIds) {
      const needed = qtyByBatch.get(batchId)!;
      const balance = lockedMap.get(batchId);
      const available = balance ? balance.qty - balance.reserved_qty : 0;
      if (available < needed) {
        throw AppError.conflict(
          `Insufficient available stock for batch ID ${batchId} in source warehouse (available: ${available}, requested: ${needed})`,
          'INSUFFICIENT_STOCK'
        );
      }
    }

    const transferNo = generateDocNo('TRF');
    const transferDate = input.transfer_date ?? todayDateString();

    const [transferRes] = await conn.query<ResultSetHeader>(
      `INSERT INTO stock_transfers
       (transfer_no, from_warehouse_id, to_warehouse_id, transfer_date, status, notes, idempotency_key, created_by)
       VALUES (?, ?, ?, ?, 'completed', ?, ?, ?)`,
      [
        transferNo,
        input.from_warehouse_id,
        input.to_warehouse_id,
        transferDate,
        input.notes ?? null,
        input.idempotency_key ?? null,
        userId,
      ]
    );
    const transferId = transferRes.insertId;

    for (const batchId of sortedBatchIds) {
      const qtyBase = qtyByBatch.get(batchId)!;

      await conn.query(
        `INSERT INTO stock_transfer_items (transfer_id, batch_id, qty_base) VALUES (?, ?, ?)`,
        [transferId, batchId, qtyBase]
      );

      // Atomic -qty on source warehouse and +qty on destination warehouse via stock_movements
      await conn.query(
        `INSERT INTO stock_movements
         (warehouse_id, batch_id, movement_type, qty_change, ref_type, ref_id, notes, created_by)
         VALUES (?, ?, 'transfer_out', ?, 'stock_transfer', ?, ?, ?)`,
        [
          input.from_warehouse_id,
          batchId,
          -qtyBase,
          transferId,
          input.notes ?? `Transfer ${transferNo} out to WH#${input.to_warehouse_id}`,
          userId,
        ]
      );

      await conn.query(
        `INSERT INTO stock_movements
         (warehouse_id, batch_id, movement_type, qty_change, ref_type, ref_id, notes, created_by)
         VALUES (?, ?, 'transfer_in', ?, 'stock_transfer', ?, ?, ?)`,
        [
          input.to_warehouse_id,
          batchId,
          qtyBase,
          transferId,
          input.notes ?? `Transfer ${transferNo} in from WH#${input.from_warehouse_id}`,
          userId,
        ]
      );
    }

    const transfer = await fetchTransferDetail(conn, transferId);
    return { transfer, idempotent: false };
  });
}

// ============================================================================
// P1: Stock Opnames (Draft -> Post)
// ============================================================================

async function fetchOpnameDetail(conn: PoolConnection | typeof pool, opnameId: number) {
  const [headers] = await conn.query<RowDataPacket[]>(
    `SELECT so.id, so.opname_no, so.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
            so.opname_date, so.status, so.notes,
            so.created_by, cu.full_name AS created_by_name,
            so.posted_by, pu.full_name AS posted_by_name,
            so.posted_at, so.created_at,
            sa.id AS adjustment_id, sa.adjustment_no
     FROM stock_opnames so
     JOIN warehouses w ON w.id = so.warehouse_id
     JOIN users cu ON cu.id = so.created_by
     LEFT JOIN users pu ON pu.id = so.posted_by
     LEFT JOIN stock_adjustments sa ON sa.opname_id = so.id
     WHERE so.id = ?
     LIMIT 1`,
    [opnameId]
  );
  if (headers.length === 0) {
    throw AppError.notFound('Stock opname not found', 'OPNAME_NOT_FOUND');
  }

  const [items] = await conn.query<RowDataPacket[]>(
    `SELECT soi.id, soi.batch_id, ib.batch_no, ib.expiry_date,
            ib.item_id, i.code AS item_code, i.name AS item_name,
            soi.system_qty, soi.physical_qty, soi.difference, soi.notes
     FROM stock_opname_items soi
     JOIN item_batches ib ON ib.id = soi.batch_id
     JOIN items i ON i.id = ib.item_id
     WHERE soi.opname_id = ?
     ORDER BY soi.id ASC`,
    [opnameId]
  );

  return { ...headers[0], items };
}

export async function listOpnames(query: Record<string, unknown>) {
  const { page, limit, offset } = parsePagination(query);
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (query.warehouse_id) {
    conditions.push('so.warehouse_id = ?');
    params.push(Number(query.warehouse_id));
  }
  if (typeof query.status === 'string' && ['draft', 'posted'].includes(query.status)) {
    conditions.push('so.status = ?');
    params.push(query.status);
  }
  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const [countRows] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS total FROM stock_opnames so ${whereClause}`,
    params
  );
  const total = Number(countRows[0]?.total ?? 0);

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT so.id, so.opname_no, so.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
            so.opname_date, so.status, so.notes, so.created_by, cu.full_name AS created_by_name,
            so.posted_by, so.posted_at, so.created_at,
            COUNT(soi.id) AS line_count
     FROM stock_opnames so
     JOIN warehouses w ON w.id = so.warehouse_id
     JOIN users cu ON cu.id = so.created_by
     LEFT JOIN stock_opname_items soi ON soi.opname_id = so.id
     ${whereClause}
     GROUP BY so.id, w.code, w.name, cu.full_name
     ORDER BY so.created_at DESC, so.id DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return { items: rows, meta: { page, limit, total } };
}

export async function getOpnameById(id: number) {
  return fetchOpnameDetail(pool, id);
}

export async function createOpname(input: CreateOpnameInput, userId: number) {
  const seenBatches = new Set<number>();
  for (const item of input.items) {
    if (seenBatches.has(item.batch_id)) {
      throw AppError.badRequest(
        `Duplicate batch_id ${item.batch_id} in opname count sheet`,
        'DUPLICATE_BATCH_IN_OPNAME'
      );
    }
    seenBatches.add(item.batch_id);
  }

  return withTransaction(async (conn) => {
    const [whRows] = await conn.query<RowDataPacket[]>(
      `SELECT id, is_active FROM warehouses WHERE id = ? LIMIT 1`,
      [input.warehouse_id]
    );
    if (whRows.length === 0) {
      throw AppError.notFound('Warehouse not found', 'WAREHOUSE_NOT_FOUND');
    }
    if (!Boolean(whRows[0].is_active)) {
      throw AppError.badRequest('Warehouse is inactive', 'WAREHOUSE_INACTIVE');
    }

    const batchIds = Array.from(seenBatches).sort((a, b) => a - b);
    const placeholders = batchIds.map(() => '?').join(',');

    const [validBatches] = await conn.query<RowDataPacket[]>(
      `SELECT id FROM item_batches WHERE id IN (${placeholders})`,
      batchIds
    );
    if (validBatches.length !== batchIds.length) {
      throw AppError.notFound('One or more batch IDs do not exist', 'BATCH_NOT_FOUND');
    }

    // Snapshot current system_qty from stock_balances
    const [balanceRows] = await conn.query<RowDataPacket[]>(
      `SELECT batch_id, qty FROM stock_balances
       WHERE warehouse_id = ? AND batch_id IN (${placeholders})`,
      [input.warehouse_id, ...batchIds]
    );
    const systemQtyMap = new Map<number, number>();
    for (const row of balanceRows) {
      systemQtyMap.set(Number(row.batch_id), Number(row.qty));
    }

    const opnameNo = generateDocNo('OPN');
    const opnameDate = input.opname_date ?? todayDateString();

    const [opnameRes] = await conn.query<ResultSetHeader>(
      `INSERT INTO stock_opnames (opname_no, warehouse_id, opname_date, status, notes, created_by)
       VALUES (?, ?, ?, 'draft', ?, ?)`,
      [opnameNo, input.warehouse_id, opnameDate, input.notes ?? null, userId]
    );
    const opnameId = opnameRes.insertId;

    for (const item of input.items) {
      const systemQty = systemQtyMap.get(item.batch_id) ?? 0;
      await conn.query(
        `INSERT INTO stock_opname_items (opname_id, batch_id, system_qty, physical_qty, notes)
         VALUES (?, ?, ?, ?, ?)`,
        [opnameId, item.batch_id, systemQty, item.physical_qty, item.notes ?? null]
      );
    }

    return fetchOpnameDetail(conn, opnameId);
  });
}

export async function postOpname(opnameId: number, userId: number) {
  return withTransaction(async (conn) => {
    const [opnameRows] = await conn.query<RowDataPacket[]>(
      `SELECT id, opname_no, warehouse_id, opname_date, status, notes
       FROM stock_opnames
       WHERE id = ?
       FOR UPDATE`,
      [opnameId]
    );
    if (opnameRows.length === 0) {
      throw AppError.notFound('Stock opname not found', 'OPNAME_NOT_FOUND');
    }

    const opname = opnameRows[0];
    if (opname.status !== 'draft') {
      throw AppError.conflict('Stock opname has already been posted', 'OPNAME_ALREADY_POSTED');
    }

    const [lineRows] = await conn.query<RowDataPacket[]>(
      `SELECT id, batch_id, system_qty, physical_qty, difference, notes
       FROM stock_opname_items
       WHERE opname_id = ?
       ORDER BY batch_id ASC`,
      [opnameId]
    );

    const varianceLines = lineRows.filter((l) => Number(l.difference) !== 0);

    if (varianceLines.length > 0) {
      const batchIds = varianceLines.map((l) => Number(l.batch_id));
      const placeholders = batchIds.map(() => '?').join(',');

      const [lockedBalances] = await conn.query<RowDataPacket[]>(
        `SELECT warehouse_id, batch_id, qty, reserved_qty
         FROM stock_balances
         WHERE warehouse_id = ? AND batch_id IN (${placeholders})
         ORDER BY warehouse_id ASC, batch_id ASC
         FOR UPDATE`,
        [opname.warehouse_id, ...batchIds]
      );
      const balanceMap = new Map<number, { qty: number; reserved_qty: number }>();
      for (const b of lockedBalances) {
        balanceMap.set(Number(b.batch_id), {
          qty: Number(b.qty),
          reserved_qty: Number(b.reserved_qty),
        });
      }

      for (const line of varianceLines) {
        const diff = Number(line.difference);
        if (diff < 0) {
          const current = balanceMap.get(Number(line.batch_id)) ?? { qty: 0, reserved_qty: 0 };
          const available = current.qty - current.reserved_qty;
          if (available + diff < 0) {
            throw AppError.conflict(
              `Posting opname would reduce batch ID ${line.batch_id} below reserved stock (available: ${available}, difference: ${diff})`,
              'INSUFFICIENT_STOCK'
            );
          }
        }
      }

      const adjustmentNo = generateDocNo('ADJ');
      const [adjRes] = await conn.query<ResultSetHeader>(
        `INSERT INTO stock_adjustments
         (adjustment_no, warehouse_id, opname_id, adjustment_date, reason, created_by)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          adjustmentNo,
          opname.warehouse_id,
          opnameId,
          todayDateString(),
          `Posted from stock opname ${opname.opname_no}`,
          userId,
        ]
      );
      const adjustmentId = adjRes.insertId;

      for (const line of varianceLines) {
        const diff = Number(line.difference);
        await conn.query(
          `INSERT INTO stock_adjustment_items (adjustment_id, batch_id, qty_change, notes)
           VALUES (?, ?, ?, ?)`,
          [adjustmentId, line.batch_id, diff, line.notes ?? null]
        );

        await conn.query(
          `INSERT INTO stock_movements
           (warehouse_id, batch_id, movement_type, qty_change, ref_type, ref_id, notes, created_by)
           VALUES (?, ?, 'opname_adjustment', ?, 'stock_opname', ?, ?, ?)`,
          [
            opname.warehouse_id,
            line.batch_id,
            diff,
            opnameId,
            `Opname ${opname.opname_no} variance (${line.system_qty} -> ${line.physical_qty})`,
            userId,
          ]
        );
      }
    }

    await conn.query(
      `UPDATE stock_opnames
       SET status = 'posted', posted_by = ?, posted_at = NOW()
       WHERE id = ?`,
      [userId, opnameId]
    );

    return fetchOpnameDetail(conn, opnameId);
  });
}

// ============================================================================
// P1: Manual Stock Adjustments
// ============================================================================

async function fetchAdjustmentDetail(conn: PoolConnection | typeof pool, adjustmentId: number) {
  const [headers] = await conn.query<RowDataPacket[]>(
    `SELECT sa.id, sa.adjustment_no, sa.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
            sa.opname_id, so.opname_no, sa.adjustment_date, sa.reason, sa.idempotency_key,
            sa.created_by, u.full_name AS created_by_name, sa.created_at
     FROM stock_adjustments sa
     JOIN warehouses w ON w.id = sa.warehouse_id
     LEFT JOIN stock_opnames so ON so.id = sa.opname_id
     JOIN users u ON u.id = sa.created_by
     WHERE sa.id = ?
     LIMIT 1`,
    [adjustmentId]
  );
  if (headers.length === 0) {
    throw AppError.notFound('Stock adjustment not found', 'ADJUSTMENT_NOT_FOUND');
  }

  const [items] = await conn.query<RowDataPacket[]>(
    `SELECT sai.id, sai.batch_id, ib.batch_no, ib.expiry_date,
            ib.item_id, i.code AS item_code, i.name AS item_name,
            sai.qty_change, sai.notes
     FROM stock_adjustment_items sai
     JOIN item_batches ib ON ib.id = sai.batch_id
     JOIN items i ON i.id = ib.item_id
     WHERE sai.adjustment_id = ?
     ORDER BY sai.id ASC`,
    [adjustmentId]
  );

  return { ...headers[0], items };
}

export async function listAdjustments(query: Record<string, unknown>) {
  const { page, limit, offset } = parsePagination(query);
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (query.warehouse_id) {
    conditions.push('sa.warehouse_id = ?');
    params.push(Number(query.warehouse_id));
  }
  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const [countRows] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS total FROM stock_adjustments sa ${whereClause}`,
    params
  );
  const total = Number(countRows[0]?.total ?? 0);

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT sa.id, sa.adjustment_no, sa.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
            sa.opname_id, sa.adjustment_date, sa.reason, sa.idempotency_key,
            sa.created_by, u.full_name AS created_by_name, sa.created_at,
            COUNT(sai.id) AS line_count
     FROM stock_adjustments sa
     JOIN warehouses w ON w.id = sa.warehouse_id
     JOIN users u ON u.id = sa.created_by
     LEFT JOIN stock_adjustment_items sai ON sai.adjustment_id = sa.id
     ${whereClause}
     GROUP BY sa.id, w.code, w.name, u.full_name
     ORDER BY sa.created_at DESC, sa.id DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return { items: rows, meta: { page, limit, total } };
}

export async function getAdjustmentById(id: number) {
  return fetchAdjustmentDetail(pool, id);
}

export async function createAdjustment(input: CreateAdjustmentInput, userId: number) {
  return withTransaction(async (conn) => {
    if (input.idempotency_key) {
      const [existing] = await conn.query<RowDataPacket[]>(
        `SELECT id FROM stock_adjustments WHERE idempotency_key = ? LIMIT 1`,
        [input.idempotency_key]
      );
      if (existing.length > 0) {
        const adjustment = await fetchAdjustmentDetail(conn, Number(existing[0].id));
        return { adjustment, idempotent: true };
      }
    }

    const [whRows] = await conn.query<RowDataPacket[]>(
      `SELECT id, is_active FROM warehouses WHERE id = ? LIMIT 1`,
      [input.warehouse_id]
    );
    if (whRows.length === 0) {
      throw AppError.notFound('Warehouse not found', 'WAREHOUSE_NOT_FOUND');
    }
    if (!Boolean(whRows[0].is_active)) {
      throw AppError.badRequest('Warehouse is inactive', 'WAREHOUSE_INACTIVE');
    }

    const netChangeByBatch = new Map<number, number>();
    for (const item of input.items) {
      netChangeByBatch.set(item.batch_id, (netChangeByBatch.get(item.batch_id) ?? 0) + item.qty_change);
    }
    const sortedBatchIds = Array.from(netChangeByBatch.keys()).sort((a, b) => a - b);
    const placeholders = sortedBatchIds.map(() => '?').join(',');

    const [validBatches] = await conn.query<RowDataPacket[]>(
      `SELECT id FROM item_batches WHERE id IN (${placeholders})`,
      sortedBatchIds
    );
    if (validBatches.length !== sortedBatchIds.length) {
      throw AppError.notFound('One or more batch IDs do not exist', 'BATCH_NOT_FOUND');
    }

    const [lockedRows] = await conn.query<RowDataPacket[]>(
      `SELECT warehouse_id, batch_id, qty, reserved_qty
       FROM stock_balances
       WHERE warehouse_id = ? AND batch_id IN (${placeholders})
       ORDER BY warehouse_id ASC, batch_id ASC
       FOR UPDATE`,
      [input.warehouse_id, ...sortedBatchIds]
    );
    const balanceMap = new Map<number, { qty: number; reserved_qty: number }>();
    for (const row of lockedRows) {
      balanceMap.set(Number(row.batch_id), {
        qty: Number(row.qty),
        reserved_qty: Number(row.reserved_qty),
      });
    }

    for (const batchId of sortedBatchIds) {
      const delta = netChangeByBatch.get(batchId)!;
      if (delta < 0) {
        const current = balanceMap.get(batchId) ?? { qty: 0, reserved_qty: 0 };
        const available = current.qty - current.reserved_qty;
        if (available + delta < 0) {
          throw AppError.conflict(
            `Adjustment would drop batch ID ${batchId} below reserved stock (available: ${available}, change: ${delta})`,
            'INSUFFICIENT_STOCK'
          );
        }
      }
    }

    const adjustmentNo = generateDocNo('ADJ');
    const adjustmentDate = input.adjustment_date ?? todayDateString();

    const [adjRes] = await conn.query<ResultSetHeader>(
      `INSERT INTO stock_adjustments
       (adjustment_no, warehouse_id, adjustment_date, reason, idempotency_key, created_by)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        adjustmentNo,
        input.warehouse_id,
        adjustmentDate,
        input.reason,
        input.idempotency_key ?? null,
        userId,
      ]
    );
    const adjustmentId = adjRes.insertId;

    for (const item of input.items) {
      await conn.query(
        `INSERT INTO stock_adjustment_items (adjustment_id, batch_id, qty_change, notes)
         VALUES (?, ?, ?, ?)`,
        [adjustmentId, item.batch_id, item.qty_change, item.notes ?? null]
      );

      await conn.query(
        `INSERT INTO stock_movements
         (warehouse_id, batch_id, movement_type, qty_change, ref_type, ref_id, notes, created_by)
         VALUES (?, ?, 'adjustment', ?, 'stock_adjustment', ?, ?, ?)`,
        [
          input.warehouse_id,
          item.batch_id,
          item.qty_change,
          adjustmentId,
          item.notes ?? input.reason,
          userId,
        ]
      );
    }

    const adjustment = await fetchAdjustmentDetail(conn, adjustmentId);
    return { adjustment, idempotent: false };
  });
}

// ============================================================================
// P1: Stock Movement Ledger (Append-Only History)
// ============================================================================

export async function listMovements(query: Record<string, unknown>) {
  const { page, limit, offset } = parsePagination(query);
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (query.warehouse_id) {
    conditions.push('sm.warehouse_id = ?');
    params.push(Number(query.warehouse_id));
  }
  if (query.item_id) {
    conditions.push('ib.item_id = ?');
    params.push(Number(query.item_id));
  }
  if (query.batch_id) {
    conditions.push('sm.batch_id = ?');
    params.push(Number(query.batch_id));
  }
  const moveType = (query.movement_type ?? query.type) as string | undefined;
  if (moveType && moveType.trim()) {
    conditions.push('sm.movement_type = ?');
    params.push(moveType.trim());
  }
  if (typeof query.date_from === 'string' && query.date_from.trim()) {
    conditions.push('sm.created_at >= ?');
    params.push(`${query.date_from.trim()} 00:00:00`);
  }
  if (typeof query.date_to === 'string' && query.date_to.trim()) {
    conditions.push('sm.created_at <= ?');
    params.push(`${query.date_to.trim()} 23:59:59`);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const [countRows] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS total
     FROM stock_movements sm
     JOIN item_batches ib ON ib.id = sm.batch_id
     ${whereClause}`,
    params
  );
  const total = Number(countRows[0]?.total ?? 0);

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT sm.id, sm.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
            sm.batch_id, ib.batch_no, ib.expiry_date,
            ib.item_id, i.code AS item_code, i.name AS item_name,
            sm.movement_type, sm.qty_change, sm.ref_type, sm.ref_id, sm.notes,
            sm.created_by, u.full_name AS created_by_name, sm.created_at
     FROM stock_movements sm
     JOIN warehouses w ON w.id = sm.warehouse_id
     JOIN item_batches ib ON ib.id = sm.batch_id
     JOIN items i ON i.id = ib.item_id
     JOIN users u ON u.id = sm.created_by
     ${whereClause}
     ORDER BY sm.created_at DESC, sm.id DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return { items: rows, meta: { page, limit, total } };
}
