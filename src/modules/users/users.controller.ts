import { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response';
import * as usersService from './users.service';

export async function listUsersHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const { items, meta } = await usersService.listUsers(req.query as Record<string, unknown>);
    return sendSuccess(res, items, 200, meta);
  } catch (error) {
    next(error);
  }
}

export async function getUserHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const user = await usersService.getUserById(Number(req.params.id));
    return sendSuccess(res, user, 200);
  } catch (error) {
    next(error);
  }
}

export async function createUserHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const user = await usersService.createUser(req.body);
    return sendSuccess(res, user, 201);
  } catch (error) {
    next(error);
  }
}

export async function updateUserHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const user = await usersService.updateUser(Number(req.params.id), req.body, req.user!.userId);
    return sendSuccess(res, user, 200);
  } catch (error) {
    next(error);
  }
}
