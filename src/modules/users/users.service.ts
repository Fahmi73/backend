import bcrypt from 'bcryptjs';
import { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { pool, withTransaction } from '../../config/db';
import { UserRole } from '../../types/express';
import { AppError } from '../../utils/errors';
import { generateDocNo, parsePagination } from '../../utils/response';
import { CreateUserInput, UpdateUserInput } from './users.schema';

interface UserRow extends RowDataPacket {
  id: number;
  username: string;
  email: string | null;
  full_name: string;
  role: UserRole;
  is_active: number | boolean;
  customer_id: number | null;
  created_at: Date;
  updated_at: Date;
}

function serialize(row: UserRow) {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    full_name: row.full_name,
    role: row.role,
    is_active: Boolean(row.is_active),
    customer_id: row.customer_id ?? null,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export async function listUsers(query: Record<string, unknown>) {
  const { page, limit, offset } = parsePagination(query);
  const conditions: string[] = [];
  const params: unknown[] = [];

  if (typeof query.role === 'string' && query.role.trim()) {
    conditions.push('u.role = ?');
    params.push(query.role.trim());
  }

  if (query.is_active !== undefined && query.is_active !== '') {
    const activeVal = query.is_active === 'true' || query.is_active === true || query.is_active === '1';
    conditions.push('u.is_active = ?');
    params.push(activeVal ? 1 : 0);
  }

  if (typeof query.search === 'string' && query.search.trim()) {
    const like = `%${query.search.trim()}%`;
    conditions.push('(u.username LIKE ? OR u.full_name LIKE ? OR u.email LIKE ?)');
    params.push(like, like, like);
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

  const [countRows] = await pool.query<RowDataPacket[]>(
    `SELECT COUNT(*) AS total FROM users u ${whereClause}`,
    params
  );
  const total = Number(countRows[0]?.total ?? 0);

  const [rows] = await pool.query<UserRow[]>(
    `SELECT u.id, u.username, u.email, u.full_name, u.role, u.is_active,
            c.id AS customer_id, u.created_at, u.updated_at
     FROM users u
     LEFT JOIN customers c ON c.user_id = u.id
     ${whereClause}
     ORDER BY u.id DESC
     LIMIT ? OFFSET ?`,
    [...params, limit, offset]
  );

  return {
    items: rows.map(serialize),
    meta: { page, limit, total },
  };
}

export async function getUserById(id: number) {
  const [rows] = await pool.query<UserRow[]>(
    `SELECT u.id, u.username, u.email, u.full_name, u.role, u.is_active,
            c.id AS customer_id, u.created_at, u.updated_at
     FROM users u
     LEFT JOIN customers c ON c.user_id = u.id
     WHERE u.id = ?
     LIMIT 1`,
    [id]
  );
  if (rows.length === 0) {
    throw AppError.notFound('User not found', 'USER_NOT_FOUND');
  }
  return serialize(rows[0]);
}

export async function createUser(input: CreateUserInput) {
  const passwordHash = await bcrypt.hash(input.password, 10);

  return withTransaction(async (conn) => {
    const [result] = await conn.query<ResultSetHeader>(
      `INSERT INTO users (username, email, password_hash, full_name, role, is_active)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [
        input.username,
        input.email ?? null,
        passwordHash,
        input.full_name,
        input.role,
        input.is_active ? 1 : 0,
      ]
    );
    const userId = result.insertId;

    if (input.role === 'customer') {
      await conn.query<ResultSetHeader>(
        `INSERT INTO customers (user_id, code, name, email, credit_limit, is_active)
         VALUES (?, ?, ?, ?, 0.00, ?)`,
        [userId, generateDocNo('CUST'), input.full_name, input.email ?? null, input.is_active ? 1 : 0]
      );
    }

    const [rows] = await conn.query<UserRow[]>(
      `SELECT u.id, u.username, u.email, u.full_name, u.role, u.is_active,
              c.id AS customer_id, u.created_at, u.updated_at
       FROM users u
       LEFT JOIN customers c ON c.user_id = u.id
       WHERE u.id = ?`,
      [userId]
    );

    return serialize(rows[0]);
  });
}

export async function updateUser(id: number, input: UpdateUserInput, actingUserId: number) {
  if (id === actingUserId && input.is_active === false) {
    throw AppError.badRequest('You cannot deactivate your own admin account', 'SELF_DEACTIVATE_FORBIDDEN');
  }

  return withTransaction(async (conn) => {
    const [existing] = await conn.query<UserRow[]>(
      `SELECT id, username, email, full_name, role, is_active FROM users WHERE id = ? FOR UPDATE`,
      [id]
    );
    if (existing.length === 0) {
      throw AppError.notFound('User not found', 'USER_NOT_FOUND');
    }

    const updates: string[] = [];
    const params: unknown[] = [];

    if (input.username !== undefined) {
      updates.push('username = ?');
      params.push(input.username);
    }
    if (input.email !== undefined) {
      updates.push('email = ?');
      params.push(input.email);
    }
    if (input.full_name !== undefined) {
      updates.push('full_name = ?');
      params.push(input.full_name);
    }
    if (input.role !== undefined) {
      updates.push('role = ?');
      params.push(input.role);
    }
    if (input.is_active !== undefined) {
      updates.push('is_active = ?');
      params.push(input.is_active ? 1 : 0);
    }
    if (input.password !== undefined) {
      const hash = await bcrypt.hash(input.password, 10);
      updates.push('password_hash = ?');
      params.push(hash);
    }

    if (updates.length > 0) {
      params.push(id);
      await conn.query(`UPDATE users SET ${updates.join(', ')} WHERE id = ?`, params);
    }

    const effectiveRole = input.role ?? existing[0].role;
    if (effectiveRole === 'customer') {
      const [cust] = await conn.query<RowDataPacket[]>(
        `SELECT id FROM customers WHERE user_id = ? LIMIT 1`,
        [id]
      );
      if (cust.length === 0) {
        await conn.query(
          `INSERT INTO customers (user_id, code, name, email, credit_limit, is_active)
           VALUES (?, ?, ?, ?, 0.00, ?)`,
          [
            id,
            generateDocNo('CUST'),
            input.full_name ?? existing[0].full_name,
            input.email !== undefined ? input.email : existing[0].email,
            (input.is_active ?? Boolean(existing[0].is_active)) ? 1 : 0,
          ]
        );
      }
    }

    const [rows] = await conn.query<UserRow[]>(
      `SELECT u.id, u.username, u.email, u.full_name, u.role, u.is_active,
              c.id AS customer_id, u.created_at, u.updated_at
       FROM users u
       LEFT JOIN customers c ON c.user_id = u.id
       WHERE u.id = ?`,
      [id]
    );
    return serialize(rows[0]);
  });
}
