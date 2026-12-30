import { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response';
import * as authService from './auth.service';

export async function loginHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await authService.login(req.body);
    return sendSuccess(res, result, 200);
  } catch (error) {
    next(error);
  }
}

export async function registerHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await authService.registerCustomer(req.body);
    return sendSuccess(res, result, 201);
  } catch (error) {
    next(error);
  }
}

export async function meHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const result = await authService.getCurrentProfile(req.user!.userId);
    return sendSuccess(res, result, 200);
  } catch (error) {
    next(error);
  }
}
