import bcrypt from 'bcryptjs';
import jwt, { SignOptions } from 'jsonwebtoken';
import { ResultSetHeader, RowDataPacket } from 'mysql2/promise';
import { pool, withTransaction } from '../../config/db';
import { env } from '../../config/env';
import { JwtPayload } from '../../middleware/authenticate';
import { UserRole } from '../../types/express';
import { AppError } from '../../utils/errors';
import { generateDocNo } from '../../utils/response';
import { LoginInput, RegisterInput } from './auth.schema';

interface UserRow extends RowDataPacket {
  id: number;
  username: string;
  email: string | null;
  password_hash: string;
  full_name: string;
  role: UserRole;
  is_active: number | boolean;
  created_at: Date;
  updated_at: Date;
}

interface CustomerRow extends RowDataPacket {
  id: number;
  user_id: number | null;
  code: string;
  name: string;
  customer_group_id: number | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  credit_limit: number;
  is_active: number | boolean;
}

function signToken(payload: JwtPayload): string {
  const options: SignOptions = {
    expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn'],
  };
  return jwt.sign(payload, env.JWT_SECRET, options);
}

function serializeUser(row: UserRow) {
  return {
    id: row.id,
    username: row.username,
    email: row.email,
    full_name: row.full_name,
    role: row.role,
    is_active: Boolean(row.is_active),
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

function serializeCustomer(row: CustomerRow | undefined) {
  if (!row) return null;
  return {
    id: row.id,
    user_id: row.user_id,
    code: row.code,
    name: row.name,
    customer_group_id: row.customer_group_id,
    phone: row.phone,
    email: row.email,
    address: row.address,
    credit_limit: row.credit_limit,
    is_active: Boolean(row.is_active),
  };
}

export async function login(input: LoginInput) {
  const loginKey = (input.identifier ?? input.username ?? input.email ?? '').trim();

  const [rows] = await pool.query<UserRow[]>(
    `SELECT id, username, email, password_hash, full_name, role, is_active, created_at, updated_at
     FROM users
     WHERE username = ? OR email = ?
     LIMIT 1`,
    [loginKey, loginKey]
  );

  if (rows.length === 0) {
    throw AppError.unauthorized('Invalid username/email or password', 'INVALID_CREDENTIALS');
  }

  const user = rows[0];
  if (!Boolean(user.is_active)) {
    throw AppError.forbidden('Your account has been deactivated', 'ACCOUNT_INACTIVE');
  }

  const valid = await bcrypt.compare(input.password, user.password_hash);
  if (!valid) {
    throw AppError.unauthorized('Invalid username/email or password', 'INVALID_CREDENTIALS');
  }

  const [customerRows] = await pool.query<CustomerRow[]>(
    `SELECT id, user_id, code, name, customer_group_id, phone, email, address, credit_limit, is_active
     FROM customers
     WHERE user_id = ?
     LIMIT 1`,
    [user.id]
  );

  const customer = customerRows[0];
  const token = signToken({
    userId: user.id,
    role: user.role,
    customerId: customer?.id ?? null,
  });

  return {
    token,
    user: serializeUser(user),
    customer: serializeCustomer(customer),
  };
}

export async function registerCustomer(input: RegisterInput) {
  const passwordHash = await bcrypt.hash(input.password, 10);

  return withTransaction(async (conn) => {
    const [existing] = await conn.query<RowDataPacket[]>(
      `SELECT id, username, email FROM users WHERE username = ? OR email = ? LIMIT 1`,
      [input.username, input.email]
    );

    if (existing.length > 0) {
      const conflictField = existing[0].username === input.username ? 'username' : 'email';
      throw AppError.conflict(
        `A user with that ${conflictField} already exists`,
        'DUPLICATE_ENTRY',
        [{ field: conflictField, message: `${conflictField} is already taken` }]
      );
    }

    const [userResult] = await conn.query<ResultSetHeader>(
      `INSERT INTO users (username, email, password_hash, full_name, role, is_active)
       VALUES (?, ?, ?, ?, 'customer', TRUE)`,
      [input.username, input.email, passwordHash, input.full_name]
    );
    const userId = userResult.insertId;

    const [groupRows] = await conn.query<RowDataPacket[]>(
      `SELECT id FROM customer_groups WHERE LOWER(name) IN ('umum', 'regular', 'retail') ORDER BY id ASC LIMIT 1`
    );
    const defaultGroupId = groupRows.length > 0 ? Number(groupRows[0].id) : null;
    const customerCode = generateDocNo('CUST');

    const [customerResult] = await conn.query<ResultSetHeader>(
      `INSERT INTO customers (user_id, code, name, customer_group_id, phone, email, address, credit_limit, is_active)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0.00, TRUE)`,
      [
        userId,
        customerCode,
        input.full_name,
        defaultGroupId,
        input.phone ?? null,
        input.email,
        input.address ?? null,
      ]
    );
    const customerId = customerResult.insertId;

    const [userRows] = await conn.query<UserRow[]>(
      `SELECT id, username, email, password_hash, full_name, role, is_active, created_at, updated_at
       FROM users WHERE id = ?`,
      [userId]
    );
    const [customerRows] = await conn.query<CustomerRow[]>(
      `SELECT id, user_id, code, name, customer_group_id, phone, email, address, credit_limit, is_active
       FROM customers WHERE id = ?`,
      [customerId]
    );

    const token = signToken({
      userId,
      role: 'customer',
      customerId,
    });

    return {
      token,
      user: serializeUser(userRows[0]),
      customer: serializeCustomer(customerRows[0]),
    };
  });
}

export async function getCurrentProfile(userId: number) {
  const [userRows] = await pool.query<UserRow[]>(
    `SELECT id, username, email, password_hash, full_name, role, is_active, created_at, updated_at
     FROM users
     WHERE id = ?
     LIMIT 1`,
    [userId]
  );

  if (userRows.length === 0) {
    throw AppError.notFound('User not found', 'USER_NOT_FOUND');
  }

  const [customerRows] = await pool.query<CustomerRow[]>(
    `SELECT id, user_id, code, name, customer_group_id, phone, email, address, credit_limit, is_active
     FROM customers
     WHERE user_id = ?
     LIMIT 1`,
    [userId]
  );

  return {
    user: serializeUser(userRows[0]),
    customer: serializeCustomer(customerRows[0]),
  };
}
