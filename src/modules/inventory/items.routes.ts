import { NextFunction, Request, Response, Router } from 'express';
import { authenticate, optionalAuthenticate } from '../../middleware/authenticate';
import { authorize } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import { sendSuccess } from '../../utils/response';
import {
  barcodeParamSchema,
  createItemSchema,
  itemIdParamSchema,
  updateItemSchema,
} from './items.schema';
import * as itemsService from './items.service';

const router = Router();

// Public / Staff item catalog listing
router.get('/', optionalAuthenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { items, meta } = await itemsService.listItems(
      req.query as Record<string, unknown>,
      req.user?.role
    );
    return sendSuccess(res, items, 200, meta);
  } catch (err) {
    next(err);
  }
});

// IMPORTANT: Register /barcode/:code BEFORE /:id so Express never matches "barcode" as :id
router.get(
  '/barcode/:code',
  authenticate,
  authorize('admin', 'pharmacist', 'cashier'),
  validate({ params: barcodeParamSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const warehouseId = req.query.warehouse_id ? Number(req.query.warehouse_id) : undefined;
      const data = await itemsService.lookupItemByBarcode(
        String(req.params.code),
        Number.isFinite(warehouseId) && warehouseId! > 0 ? warehouseId : undefined
      );
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }
);

// Public / Staff item detail
router.get(
  '/:id',
  optionalAuthenticate,
  validate({ params: itemIdParamSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await itemsService.getItemById(Number(req.params.id), req.user?.role);
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }
);

// Create medicine + packaging units
router.post(
  '/',
  authenticate,
  authorize('admin', 'pharmacist'),
  validate({ body: createItemSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await itemsService.createItem(req.body, req.user!.role);
      return sendSuccess(res, data, 201);
    } catch (err) {
      next(err);
    }
  }
);

// Update medicine + packaging units
router.put(
  '/:id',
  authenticate,
  authorize('admin', 'pharmacist'),
  validate({ params: itemIdParamSchema, body: updateItemSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await itemsService.updateItem(Number(req.params.id), req.body, req.user!.role);
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
