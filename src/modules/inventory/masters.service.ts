import { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { pool } from '../../config/db';
import { AppError } from '../../utils/errors';

// ---------- Categories ----------
export async function listCategories(search?: string) {
  const params: unknown[] = [];
  let where = '';
  if (search && search.trim()) {
    where = 'WHERE name LIKE ? OR description LIKE ?';
    const like = `%${search.trim()}%`;
    params.push(like, like);
  }
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT id, name, description FROM categories ${where} ORDER BY name ASC`,
    params
  );
  return rows;
}

export async function createCategory(input: { name: string; description?: string | null }) {
  const [result] = await pool.query<ResultSetHeader>(
    `INSERT INTO categories (name, description) VALUES (?, ?)`,
    [input.name, input.description ?? null]
  );
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT id, name, description FROM categories WHERE id = ?`,
    [result.insertId]
  );
  return rows[0];
}

export async function updateCategory(
  id: number,
  input: { name?: string; description?: string | null }
) {
  const [existing] = await pool.query<RowDataPacket[]>(`SELECT id FROM categories WHERE id = ?`, [
    id,
  ]);
  if (existing.length === 0) throw AppError.notFound('Category not found', 'CATEGORY_NOT_FOUND');

  const updates: string[] = [];
  const params: unknown[] = [];
  if (input.name !== undefined) {
    updates.push('name = ?');
    params.push(input.name);
  }
  if (input.description !== undefined) {
    updates.push('description = ?');
    params.push(input.description);
  }
  if (updates.length > 0) {
    params.push(id);
    await pool.query(`UPDATE categories SET ${updates.join(', ')} WHERE id = ?`, params);
  }

  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT id, name, description FROM categories WHERE id = ?`,
    [id]
  );
  return rows[0];
}

// ---------- Brands ----------
export async function listBrands(search?: string) {
  const params: unknown[] = [];
  let where = '';
  if (search && search.trim()) {
    where = 'WHERE name LIKE ?';
    params.push(`%${search.trim()}%`);
  }
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT id, name FROM brands ${where} ORDER BY name ASC`,
    params
  );
  return rows;
}

export async function createBrand(input: { name: string }) {
  const [result] = await pool.query<ResultSetHeader>(`INSERT INTO brands (name) VALUES (?)`, [
    input.name,
  ]);
  const [rows] = await pool.query<RowDataPacket[]>(`SELECT id, name FROM brands WHERE id = ?`, [
    result.insertId,
  ]);
  return rows[0];
}

export async function updateBrand(id: number, input: { name?: string }) {
  const [existing] = await pool.query<RowDataPacket[]>(`SELECT id FROM brands WHERE id = ?`, [id]);
  if (existing.length === 0) throw AppError.notFound('Brand not found', 'BRAND_NOT_FOUND');

  if (input.name !== undefined) {
    await pool.query(`UPDATE brands SET name = ? WHERE id = ?`, [input.name, id]);
  }
  const [rows] = await pool.query<RowDataPacket[]>(`SELECT id, name FROM brands WHERE id = ?`, [id]);
  return rows[0];
}

// ---------- Units ----------
export async function listUnits(search?: string) {
  const params: unknown[] = [];
  let where = '';
  if (search && search.trim()) {
    where = 'WHERE code LIKE ? OR name LIKE ?';
    const like = `%${search.trim()}%`;
    params.push(like, like);
  }
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT id, code, name FROM units ${where} ORDER BY name ASC`,
    params
  );
  return rows;
}

export async function createUnit(input: { code: string; name: string }) {
  const [result] = await pool.query<ResultSetHeader>(
    `INSERT INTO units (code, name) VALUES (?, ?)`,
    [input.code.toUpperCase(), input.name]
  );
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT id, code, name FROM units WHERE id = ?`,
    [result.insertId]
  );
  return rows[0];
}

export async function updateUnit(id: number, input: { code?: string; name?: string }) {
  const [existing] = await pool.query<RowDataPacket[]>(`SELECT id FROM units WHERE id = ?`, [id]);
  if (existing.length === 0) throw AppError.notFound('Unit not found', 'UNIT_NOT_FOUND');

  const updates: string[] = [];
  const params: unknown[] = [];
  if (input.code !== undefined) {
    updates.push('code = ?');
    params.push(input.code.toUpperCase());
  }
  if (input.name !== undefined) {
    updates.push('name = ?');
    params.push(input.name);
  }
  if (updates.length > 0) {
    params.push(id);
    await pool.query(`UPDATE units SET ${updates.join(', ')} WHERE id = ?`, params);
  }
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT id, code, name FROM units WHERE id = ?`,
    [id]
  );
  return rows[0];
}

// ---------- Warehouses ----------
export async function listWarehouses(query: { search?: string; is_active?: string }) {
  const conditions: string[] = [];
  const params: unknown[] = [];
  if (query.search && query.search.trim()) {
    const like = `%${query.search.trim()}%`;
    conditions.push('(code LIKE ? OR name LIKE ? OR address LIKE ?)');
    params.push(like, like, like);
  }
  if (query.is_active !== undefined && query.is_active !== '') {
    const active = query.is_active === 'true' || query.is_active === '1';
    conditions.push('is_active = ?');
    params.push(active ? 1 : 0);
  }
  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT id, code, name, address, is_active FROM warehouses ${where} ORDER BY id ASC`,
    params
  );
  return rows.map((r) => ({ ...r, is_active: Boolean(r.is_active) }));
}

export async function createWarehouse(input: {
  code: string;
  name: string;
  address?: string | null;
  is_active?: boolean;
}) {
  const [result] = await pool.query<ResultSetHeader>(
    `INSERT INTO warehouses (code, name, address, is_active) VALUES (?, ?, ?, ?)`,
    [input.code.toUpperCase(), input.name, input.address ?? null, input.is_active ?? true ? 1 : 0]
  );
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT id, code, name, address, is_active FROM warehouses WHERE id = ?`,
    [result.insertId]
  );
  return { ...rows[0], is_active: Boolean(rows[0].is_active) };
}

export async function updateWarehouse(
  id: number,
  input: { code?: string; name?: string; address?: string | null; is_active?: boolean }
) {
  const [existing] = await pool.query<RowDataPacket[]>(`SELECT id FROM warehouses WHERE id = ?`, [
    id,
  ]);
  if (existing.length === 0) throw AppError.notFound('Warehouse not found', 'WAREHOUSE_NOT_FOUND');

  const updates: string[] = [];
  const params: unknown[] = [];
  if (input.code !== undefined) {
    updates.push('code = ?');
    params.push(input.code.toUpperCase());
  }
  if (input.name !== undefined) {
    updates.push('name = ?');
    params.push(input.name);
  }
  if (input.address !== undefined) {
    updates.push('address = ?');
    params.push(input.address);
  }
  if (input.is_active !== undefined) {
    updates.push('is_active = ?');
    params.push(input.is_active ? 1 : 0);
  }
  if (updates.length > 0) {
    params.push(id);
    await pool.query(`UPDATE warehouses SET ${updates.join(', ')} WHERE id = ?`, params);
  }
  const [rows] = await pool.query<RowDataPacket[]>(
    `SELECT id, code, name, address, is_active FROM warehouses WHERE id = ?`,
    [id]
  );
  return { ...rows[0], is_active: Boolean(rows[0].is_active) };
}
