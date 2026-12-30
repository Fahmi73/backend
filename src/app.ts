import cors from 'cors';
import express, { Request, Response } from 'express';
import { checkDbConnection } from './config/db';
import { env } from './config/env';
import { errorHandler, notFoundHandler } from './middleware/errorHandler';
import authRoutes from './modules/auth/auth.routes';
import itemsRoutes from './modules/inventory/items.routes';
import {
  brandsRouter,
  categoriesRouter,
  unitsRouter,
  warehousesRouter,
} from './modules/inventory/masters.routes';
import stockRoutes from './modules/inventory/stock.routes';
import settingsRoutes from './modules/settings/settings.routes';
import usersRoutes from './modules/users/users.routes';
import { sendSuccess } from './utils/response';

export function createApp() {
  const app = express();

  const allowedOrigins = env.CORS_ORIGIN.split(',')
    .map((o) => o.trim())
    .filter(Boolean);

  app.use(
    cors({
      origin: allowedOrigins.includes('*') ? true : allowedOrigins,
      credentials: true,
    })
  );

  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.get('/health', async (_req: Request, res: Response) => {
    try {
      const dbOk = await checkDbConnection();
      return sendSuccess(res, { status: 'ok', database: dbOk ? 'connected' : 'disconnected' });
    } catch {
      return res.status(503).json({
        success: false,
        error: {
          code: 'DATABASE_UNAVAILABLE',
          message: 'Database connection check failed',
          details: [],
        },
      });
    }
  });

  // API v1 Routes
  const api = express.Router();

  // Auth, Users & Settings
  api.use('/auth', authRoutes);
  api.use('/users', usersRoutes);
  api.use('/settings', settingsRoutes);

  // Module A: Inventory Masters, Items & Stock
  api.use('/categories', categoriesRouter);
  api.use('/brands', brandsRouter);
  api.use('/units', unitsRouter);
  api.use('/warehouses', warehousesRouter);
  api.use('/items', itemsRoutes);
  api.use('/stock', stockRoutes);

  app.use('/api/v1', api);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}

export const app = createApp();
