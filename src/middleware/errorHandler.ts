import { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { env } from '../config/env';
import { AppError } from '../utils/errors';

interface MySqlError extends Error {
  code?: string;
  errno?: number;
  sqlMessage?: string;
}

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): Response {
  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        details: err.details,
      },
    });
  }

  if (err instanceof ZodError) {
    return res.status(400).json({
      success: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Request validation failed',
        details: err.errors.map((issue) => ({
          field: issue.path.join('.'),
          message: issue.message,
        })),
      },
    });
  }

  const dbErr = err as MySqlError;
  if (dbErr && typeof dbErr === 'object' && ('code' in dbErr || 'errno' in dbErr)) {
    if (dbErr.code === 'ER_DUP_ENTRY' || dbErr.errno === 1062) {
      return res.status(409).json({
        success: false,
        error: {
          code: 'DUPLICATE_ENTRY',
          message: 'A record with the same unique value already exists',
          details: env.NODE_ENV !== 'production' && dbErr.sqlMessage ? [{ message: dbErr.sqlMessage }] : [],
        },
      });
    }

    if (dbErr.code === 'ER_CHECK_CONSTRAINT_VIOLATED' || dbErr.errno === 3819) {
      const msg = dbErr.sqlMessage ?? '';
      const isStockConstraint =
        msg.includes('chk_no_negative_stock') || msg.includes('chk_reserved_qty');
      return res.status(isStockConstraint ? 409 : 400).json({
        success: false,
        error: {
          code: isStockConstraint ? 'INSUFFICIENT_STOCK' : 'CONSTRAINT_VIOLATION',
          message: isStockConstraint
            ? 'Operation would result in negative or over-reserved stock'
            : 'Database integrity constraint violated',
          details: env.NODE_ENV !== 'production' && msg ? [{ message: msg }] : [],
        },
      });
    }

    if (dbErr.code === 'ER_NO_REFERENCED_ROW_2' || dbErr.errno === 1452) {
      return res.status(400).json({
        success: false,
        error: {
          code: 'INVALID_REFERENCE',
          message: 'Referenced record does not exist',
          details: [],
        },
      });
    }

    if (dbErr.code === 'ER_ROW_IS_REFERENCED_2' || dbErr.errno === 1451) {
      return res.status(409).json({
        success: false,
        error: {
          code: 'RESOURCE_IN_USE',
          message: 'Record cannot be deleted because it is referenced by other records',
          details: [],
        },
      });
    }
  }

  console.error('Unhandled error:', err);
  return res.status(500).json({
    success: false,
    error: {
      code: 'INTERNAL_SERVER_ERROR',
      message:
        env.NODE_ENV === 'production'
          ? 'An unexpected error occurred'
          : err instanceof Error
            ? err.message
            : 'An unexpected error occurred',
      details: [],
    },
  });
}

export function notFoundHandler(req: Request, res: Response): Response {
  return res.status(404).json({
    success: false,
    error: {
      code: 'ROUTE_NOT_FOUND',
      message: `Route ${req.method} ${req.originalUrl} not found`,
      details: [],
    },
  });
}
