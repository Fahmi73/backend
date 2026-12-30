import { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { pool, withTransaction } from '../../config/db';
import { UserRole } from '../../types/express';
import { AppError } from '../../utils/errors';
import { parsePagination } from '../../utils/response';
import { CreateItemInput, ItemUnitInput, UpdateItemInput } from './items.schema';

interface ItemRow extends RowDataPacket {
  id: number;
  code: string;
  name: string;
  generic_name: string | null;
  description: string | null;
  image_url: string | null;
  category_id: number;
  category_name: string;
  brand_id: number | null;
  brand_name: string | null;
  base_unit_id: number;
  base_unit_code: string;
  base_unit_name: string;
  drug_class: string;
  buy_price: number;
  min_stock: number;
  max_stock: number;
  is_active: number | boolean;
  created_at: Date;
  updated_at: Date;
  total_qty: number;
  sellable_qty: number;
  reserved_qty: number;
  available_qty: number;
  expired_qty: number;
  stock_status: string;
}

interface ItemUnitRow extends RowDataPacket {
  id: number;
  item_id: number;
  unit_id: number;
  unit_code: string;
  unit_name: string;
  qty_in_base: number;
  barcode: string | null;
  sell_price: number;
  is_default_sale: number | boolean;
}

function isInventoryStaff(role?: UserRole): boolean {
  return role === 'admin' || role === 'pharmacist' || role === 'warehouse';
}

function isAnyStaff(role?: UserRole): boolean {
  return role === 'admin' || role === 'pharmacist' || role === 'warehouse' || role === 'cashier';
}

function formatItem(row: ItemRow, units: ItemUnitRow[], role?: UserRole) {
  const base = {
    id: row.id,
    code: row.code,
    name: row.name,
    generic_name: row.generic_name,
    description: row.description,
    image_url: row.image_url,
    category_id: row.category_id,
    category_name: row.category_name,
    brand_id: row.brand_id,
    brand_name: row.brand_name,
    base_unit_id: row.base_unit_id,
    base_unit_code: row.base_unit_code,
    base_unit_name: row.base_unit_name,
    drug_class: row.drug_class,
    is_active: Boolean(row.is_active),
    available_qty: Number(row.available_qty ?? 0),
    in_stock: Number(row.available_qty ?? 0) > 0,
    units: units.map((u) => ({
      id: u.id,
      unit_id: u.unit_id,
      unit_code: u.unit_code,
      unit_name: u.unit_name,
      qty_in_base: u.qty_in_base,
      barcode: u.barcode,
      sell_price: u.sell_price,
      is_default_sale: Boolean(u.is_default_sale),
    })),
  };

  if (isInventoryStaff(role)) {
    return {
      ...base,
      buy_price: row.buy_price,
      min_stock: row.min_stock,
      max_stock: row.max_stock,
      total_qty: Number(row.total_qty ?? 0),
      sellable_qty: Number(row.sellable_qty ?? 0),
      reserved_qty: Number(row.reserved_qty ?? 0),
      expired_qty: Number(row.expired_qty ?? 0),
      stock_status: row.stock_status ?? 'LOW',
      created_at: row.created_at,
      updated_at: row.updated_at,
    };
  }

  return base;
}

function validateItemUnitsPayload(units: ItemUnitInput[]) {
  const unitIds = new Set<number>();
  const barcodes = new Set<string>();
  for (const u of units) {
    if (unitIds.has(u.unit_id)) {
      throw AppError.badRequest(
        `Duplicate unit_id ${u.unit_id} in packaging units`,
        'DUPLICATE_ITEM_UNIT'
      );
    }
    unitIds.add(u.unit_id);
    if (u.barcode) {
      if (barcodes.has(u.barcode)) {
        throw AppError.badRequest(
          `Duplicate barcode '${u.barcode}' in packaging units`,
          'DUPLICATE_BARCODE'
        );
      }
      barcodes.add(u.barcode);
    }
  }
}

export async function listItems(query: Record<string, unknown>, role?: UserRole) {
  const { page, limit, offset } = parsePagination(query);
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (!isAnyStaff(role)) {
    conditions.push('i.is_active = TRUE');
  } else if (query.is_active !== undefined && query.is_active !== '') {
    const active = query.is_active === 'true' || query.is_active === true || query.is_active === '1';
    conditions.push('i.is_active = ?');
    params.push(active ? 1 : 0);
  }

  if (query.category_id) {
    conditions.push('i.category_id = ?');
    params.push(Number(query.category_id));
  }

  if (query.brand_id) {
    conditions.push('i.brand_id = ?');
    params.push(Number(query.brand_id));
  }

  if (typeof query.drug_class === 'string' && query.drug_class.trim()) {
    conditions.push('i.drug_class = ?');
    params.push(query.drug_class.trim());
  }

  if (typeof query.search === 'string' && query.search.trim()) {
    const like = `%${query.search.trim()}%`;
    conditions.push(
      `(i.code LIKE ? OR i.name LIKE ? OR i.generic_name LIKE ? OR EXISTS (SELECT 1 FROM item_units iu_s WHERE iu_s.item_id = i.id AND iu_s.barcode LIKE ?))`
    );
    params.push(like, like, like, like);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const [countRows] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS total FROM items i ${whereClause}`,
    params
  );
  const total = Number(countRows[0]?.total ?? 0);

  const [rows] = await pool.query<ItemRow[]>(
    `SELECT i.id, i.code, i.name, i.generic_name, i.description, i.image_url,
            i.category_id, c.name AS category_name,
            i.brand_id, b.name AS brand_name,
            i.base_unit_id, u.code AS base_unit_code, u.name AS base_unit_name,
            i.drug_class, i.buy_price, i.min_stock, i.max_stock, i.is_active,
            i.created_at, i.updated_at,
            COALESCE(vs.total_qty, 0) AS total_qty,
            COALESCE(vs.sellable_qty, 0) AS sellable_qty,
            COALESCE(vs.reserved_qty, 0) AS reserved_qty,
            COALESCE(vs.available_qty, 0) AS available_qty,
            COALESCE(vs.expired_qty, 0) AS expired_qty,
            COALESCE(vs.stock_status, 'LOW') AS stock_status
     FROM items i
     JOIN categories c ON c.id = i.category_id
     LEFT JOIN brands b ON b.id = i.brand_id
     JOIN units u ON u.id = i.base_unit_id
     LEFT JOIN v_stock vs ON vs.item_id = i.id
     ${whereClause}
     ORDER BY i.name ASC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  const itemIds = rows.map((r) => r.id);
  const unitsByItem = new Map<number, ItemUnitRow[]>();

  if (itemIds.length > 0) {
    const placeholders = itemIds.map(() => '?').join(',');
    const [unitRows] = await pool.query<ItemUnitRow[]>(
      `SELECT iu.id, iu.item_id, iu.unit_id, u.code AS unit_code, u.name AS unit_name,
              iu.qty_in_base, iu.barcode, iu.sell_price, iu.is_default_sale
       FROM item_units iu
       JOIN units u ON u.id = iu.unit_id
       WHERE iu.item_id IN (${placeholders})
       ORDER BY iu.qty_in_base ASC, iu.id ASC`,
      itemIds
    );
    for (const ur of unitRows) {
      const list = unitsByItem.get(ur.item_id) ?? [];
      list.push(ur);
      unitsByItem.set(ur.item_id, list);
    }
  }

  return {
    items: rows.map((row) => formatItem(row, unitsByItem.get(row.id) ?? [], role)),
    meta: { page, limit, total },
  };
}

export async function getItemById(id: number, role?: UserRole) {
  const activeFilter = !isAnyStaff(role) ? 'AND i.is_active = TRUE' : '';
  const [rows] = await pool.query<ItemRow[]>(
    `SELECT i.id, i.code, i.name, i.generic_name, i.description, i.image_url,
            i.category_id, c.name AS category_name,
            i.brand_id, b.name AS brand_name,
            i.base_unit_id, u.code AS base_unit_code, u.name AS base_unit_name,
            i.drug_class, i.buy_price, i.min_stock, i.max_stock, i.is_active,
            i.created_at, i.updated_at,
            COALESCE(vs.total_qty, 0) AS total_qty,
            COALESCE(vs.sellable_qty, 0) AS sellable_qty,
            COALESCE(vs.reserved_qty, 0) AS reserved_qty,
            COALESCE(vs.available_qty, 0) AS available_qty,
            COALESCE(vs.expired_qty, 0) AS expired_qty,
            COALESCE(vs.stock_status, 'LOW') AS stock_status
     FROM items i
     JOIN categories c ON c.id = i.category_id
     LEFT JOIN brands b ON b.id = i.brand_id
     JOIN units u ON u.id = i.base_unit_id
     LEFT JOIN v_stock vs ON vs.item_id = i.id
     WHERE i.id = ? ${activeFilter}
     LIMIT 1`,
    [id]
  );

  if (rows.length === 0) {
    throw AppError.notFound('Item not found', 'ITEM_NOT_FOUND');
  }

  const [unitRows] = await pool.query<ItemUnitRow[]>(
    `SELECT iu.id, iu.item_id, iu.unit_id, u.code AS unit_code, u.name AS unit_name,
            iu.qty_in_base, iu.barcode, iu.sell_price, iu.is_default_sale
     FROM item_units iu
     JOIN units u ON u.id = iu.unit_id
     WHERE iu.item_id = ?
     ORDER BY iu.qty_in_base ASC, iu.id ASC`,
    [id]
  );

  const formatted = formatItem(rows[0], unitRows, role);

  if (isInventoryStaff(role)) {
    const [batches] = await pool.query<RowDataPacket[]>(
      `SELECT ib.id AS batch_id, ib.batch_no, ib.expiry_date, ib.buy_price,
              sb.warehouse_id, w.code AS warehouse_code, w.name AS warehouse_name,
              sb.qty, sb.reserved_qty, (sb.qty - sb.reserved_qty) AS available_qty
       FROM item_batches ib
       JOIN stock_balances sb ON sb.batch_id = ib.id
       JOIN warehouses w ON w.id = sb.warehouse_id
       WHERE ib.item_id = ? AND sb.qty > 0
       ORDER BY (ib.expiry_date IS NULL) ASC, ib.expiry_date ASC, w.id ASC`,
      [id]
    );
    return { ...formatted, batches };
  }

  return formatted;
}

export async function lookupItemByBarcode(code: string, warehouseId?: number) {
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT iu.id AS item_unit_id, iu.item_id, iu.unit_id, iu.qty_in_base, iu.barcode,
            iu.sell_price, iu.is_default_sale,
            u.code AS unit_code, u.name AS unit_name,
            i.code AS item_code, i.name AS item_name, i.generic_name, i.drug_class,
            i.category_id, c.name AS category_name,
            i.base_unit_id, bu.code AS base_unit_code, i.is_active
     FROM item_units iu
     JOIN units u ON u.id = iu.unit_id
     JOIN items i ON i.id = iu.item_id
     JOIN categories c ON c.id = i.category_id
     JOIN units bu ON bu.id = i.base_unit_id
     WHERE iu.barcode = ?
     LIMIT 1`,
    [code]
  );

  if (rows.length === 0) {
    throw AppError.notFound(`No item found for barcode '${code}'`, 'BARCODE_NOT_FOUND');
  }

  const row = rows[0];
  if (!Boolean(row.is_active)) {
    throw AppError.badRequest('This item is currently inactive', 'ITEM_INACTIVE');
  }

  const stockParams: unknown[] = [row.item_id];
  let warehouseFilter = '';
  if (warehouseId) {
    warehouseFilter = 'AND sb.warehouse_id = ?';
    stockParams.push(warehouseId);
  }

  const [stockRows] = await pool.query<RowDataPacket[]>(
    `SELECT COALESCE(SUM(sb.qty - sb.reserved_qty), 0) AS available_qty_base
     FROM stock_balances sb
     JOIN item_batches ib ON ib.id = sb.batch_id
     JOIN warehouses w ON w.id = sb.warehouse_id
     WHERE ib.item_id = ?
       AND w.is_active = TRUE
       AND (ib.expiry_date IS NULL OR ib.expiry_date > CURDATE())
       ${warehouseFilter}`,
    stockParams
  );

  const availableQtyBase = Number(stockRows[0]?.available_qty_base ?? 0);
  const availableUnitQty = Math.floor(availableQtyBase / Number(row.qty_in_base));

  return {
    item: {
      id: row.item_id,
      code: row.item_code,
      name: row.item_name,
      generic_name: row.generic_name,
      drug_class: row.drug_class,
      category_id: row.category_id,
      category_name: row.category_name,
      base_unit_id: row.base_unit_id,
      base_unit_code: row.base_unit_code,
    },
    item_unit: {
      id: row.item_unit_id,
      unit_id: row.unit_id,
      unit_code: row.unit_code,
      unit_name: row.unit_name,
      qty_in_base: row.qty_in_base,
      barcode: row.barcode,
      sell_price: row.sell_price,
      is_default_sale: Boolean(row.is_default_sale),
    },
    warehouse_id: warehouseId ?? null,
    available_qty: availableQtyBase,
    available_unit_qty: availableUnitQty,
  };
}

export async function createItem(input: CreateItemInput, role: UserRole) {
  if (input.units) {
    validateItemUnitsPayload(input.units);
  }

  const itemId = await withTransaction(async (conn) => {
    const [res] = await conn.query<ResultSetHeader>(
      `INSERT INTO items
       (code, name, generic_name, description, image_url, category_id, brand_id, base_unit_id,
        drug_class, buy_price, min_stock, max_stock, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.code.toUpperCase(),
        input.name,
        input.generic_name ?? null,
        input.description ?? null,
        input.image_url ?? null,
        input.category_id,
        input.brand_id ?? null,
        input.base_unit_id,
        input.drug_class,
        input.buy_price,
        input.min_stock,
        input.max_stock,
        input.is_active ? 1 : 0,
      ]
    );
    const createdId = res.insertId;

    const unitsToInsert: ItemUnitInput[] = input.units ?? [
      {
        unit_id: input.base_unit_id,
        qty_in_base: 1,
        barcode: null,
        sell_price: input.buy_price,
        is_default_sale: true,
      },
    ];

    for (const u of unitsToInsert) {
      await conn.query(
        `INSERT INTO item_units (item_id, unit_id, qty_in_base, barcode, sell_price, is_default_sale)
         VALUES (?, ?, ?, ?, ?, ?)`,
        [
          createdId,
          u.unit_id,
          u.qty_in_base,
          u.barcode ?? null,
          u.sell_price,
          u.is_default_sale ? 1 : 0,
        ]
      );
    }

    return createdId;
  });

  return getItemById(itemId, role);
}

export async function updateItem(id: number, input: UpdateItemInput, role: UserRole) {
  if (input.units) {
    validateItemUnitsPayload(input.units);
  }

  await withTransaction(async (conn) => {
    const [existingRows] = await conn.query<RowDataPacket[]>(
      `SELECT id, min_stock, max_stock FROM items WHERE id = ? FOR UPDATE`,
      [id]
    );
    if (existingRows.length === 0) {
      throw AppError.notFound('Item not found', 'ITEM_NOT_FOUND');
    }

    const nextMin = input.min_stock ?? Number(existingRows[0].min_stock);
    const nextMax = input.max_stock ?? Number(existingRows[0].max_stock);
    if (nextMax < nextMin) {
      throw AppError.badRequest(
        'max_stock must be greater than or equal to min_stock',
        'VALIDATION_ERROR',
        [{ field: 'max_stock', message: 'max_stock must be >= min_stock' }]
      );
    }

    const updates: string[] = [];
    const params: unknown[] = [];
    const fieldMap: Array<[keyof UpdateItemInput, string, (v: unknown) => unknown]> = [
      ['code', 'code', (v) => String(v).toUpperCase()],
      ['name', 'name', (v) => v],
      ['generic_name', 'generic_name', (v) => v],
      ['description', 'description', (v) => v],
      ['image_url', 'image_url', (v) => v],
      ['category_id', 'category_id', (v) => v],
      ['brand_id', 'brand_id', (v) => v],
      ['base_unit_id', 'base_unit_id', (v) => v],
      ['drug_class', 'drug_class', (v) => v],
      ['buy_price', 'buy_price', (v) => v],
      ['min_stock', 'min_stock', (v) => v],
      ['max_stock', 'max_stock', (v) => v],
      ['is_active', 'is_active', (v) => (v ? 1 : 0)],
    ];

    for (const [key, column, transform] of fieldMap) {
      if (input[key] !== undefined) {
        updates.push(`${column} = ?`);
        params.push(transform(input[key]));
      }
    }

    if (updates.length > 0) {
      params.push(id);
      await conn.query(`UPDATE items SET ${updates.join(', ')} WHERE id = ?`, params);
    }

    if (input.units) {
      const [currentUnits] = await conn.query<RowDataPacket[]>(
        `SELECT id, unit_id FROM item_units WHERE item_id = ?`,
        [id]
      );
      const currentByUnitId = new Map<number, number>();
      for (const cu of currentUnits) {
        currentByUnitId.set(Number(cu.unit_id), Number(cu.id));
      }

      const retainedIds = new Set<number>();
      for (const u of input.units) {
        const existingUnitRowId = u.id ?? currentByUnitId.get(u.unit_id);
        if (existingUnitRowId) {
          await conn.query(
            `UPDATE item_units
             SET unit_id = ?, qty_in_base = ?, barcode = ?, sell_price = ?, is_default_sale = ?
             WHERE id = ? AND item_id = ?`,
            [
              u.unit_id,
              u.qty_in_base,
              u.barcode ?? null,
              u.sell_price,
              u.is_default_sale ? 1 : 0,
              existingUnitRowId,
              id,
            ]
          );
          retainedIds.add(existingUnitRowId);
        } else {
          const [ins] = await conn.query<ResultSetHeader>(
            `INSERT INTO item_units (item_id, unit_id, qty_in_base, barcode, sell_price, is_default_sale)
             VALUES (?, ?, ?, ?, ?, ?)`,
            [
              id,
              u.unit_id,
              u.qty_in_base,
              u.barcode ?? null,
              u.sell_price,
              u.is_default_sale ? 1 : 0,
            ]
          );
          retainedIds.add(ins.insertId);
        }
      }

      const toDelete = currentUnits
        .map((cu) => Number(cu.id))
        .filter((unitRowId) => !retainedIds.has(unitRowId));
      if (toDelete.length > 0) {
        const placeholders = toDelete.map(() => '?').join(',');
        await conn.query(`DELETE FROM item_units WHERE id IN (${placeholders}) AND item_id = ?`, [
          ...toDelete,
          id,
        ]);
      }
    }
  });

  return getItemById(id, role);
}
