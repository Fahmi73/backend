import { NextFunction, Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { RowDataPacket } from 'mysql2/promise';
import { pool } from '../config/db';
import { env } from '../config/env';
import { UserRole } from '../types/express';
import { AppError } from '../utils/errors';

export interface JwtPayload {
  userId: number;
  role: UserRole;
  customerId: number | null;
}

interface UserAuthRow extends RowDataPacket {
  id: number;
  username: string;
  email: string | null;
  full_name: string;
  role: UserRole;
  is_active: number | boolean;
  customer_id: number | null;
}

function extractToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    if (token) return token;
  }

  const cookieHeader = req.headers.cookie;
  if (cookieHeader) {
    const parts = cookieHeader.split(';');
    for (const part of parts) {
      const [rawKey, ...rest] = part.trim().split('=');
      if (rawKey === 'token') {
        const value = decodeURIComponent(rest.join('='));
        if (value) return value;
      }
    }
  }

  return null;
}

async function resolveAuthenticatedUser(token: string): Promise<Request['user']> {
  let payload: JwtPayload;
  try {
    payload = jwt.verify(token, env.JWT_SECRET) as JwtPayload;
  } catch {
    throw AppError.unauthorized('Invalid or expired authentication token', 'INVALID_TOKEN');
  }

  if (!payload || typeof payload.userId !== 'number') {
    throw AppError.unauthorized('Malformed authentication token', 'INVALID_TOKEN');
  }

  const [rows] = await pool.query<UserAuthRow[]>(
    `SELECT u.id, u.username, u.email, u.full_name, u.role, u.is_active, c.id AS customer_id
     FROM users u
     LEFT JOIN customers c ON c.user_id = u.id
     WHERE u.id = ?
     LIMIT 1`,
    [payload.userId]
  );

  if (rows.length === 0) {
    throw AppError.unauthorized('User account no longer exists', 'INVALID_TOKEN');
  }

  const user = rows[0];
  if (!Boolean(user.is_active)) {
    throw AppError.forbidden('User account is deactivated', 'ACCOUNT_INACTIVE');
  }

  return {
    userId: user.id,
    username: user.username,
    email: user.email,
    fullName: user.full_name,
    role: user.role,
    customerId: user.customer_id ?? null,
  };
}

export async function authenticate(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token = extractToken(req);
    if (!token) {
      throw AppError.unauthorized('Missing authentication token', 'UNAUTHORIZED');
    }
    req.user = await resolveAuthenticatedUser(token);
    next();
  } catch (error) {
    next(error);
  }
}

export async function optionalAuthenticate(
  req: Request,
  _res: Response,
  next: NextFunction
): Promise<void> {
  try {
    const token = extractToken(req);
    if (token) {
      req.user = await resolveAuthenticatedUser(token);
    }
    next();
  } catch (error) {
    next(error);
  }
}
