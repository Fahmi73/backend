import { NextFunction, Request, Response } from 'express';
import { UserRole } from '../types/express';
import { AppError } from '../utils/errors';

export function authorize(...allowedRoles: UserRole[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) {
      next(AppError.unauthorized('Authentication required', 'UNAUTHORIZED'));
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      next(
        AppError.forbidden(
          `Role '${req.user.role}' is not authorized to access this resource`,
          'FORBIDDEN'
        )
      );
      return;
    }
    next();
  };
}
