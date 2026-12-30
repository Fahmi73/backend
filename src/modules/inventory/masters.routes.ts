import { NextFunction, Request, Response, Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { authorize } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import { sendSuccess } from '../../utils/response';
import {
  createBrandSchema,
  createCategorySchema,
  createUnitSchema,
  createWarehouseSchema,
  idParamSchema,
  updateBrandSchema,
  updateCategorySchema,
  updateUnitSchema,
  updateWarehouseSchema,
} from './masters.schema';
import * as mastersService from './masters.service';

// Categories router (/api/v1/categories)
export const categoriesRouter = Router();
categoriesRouter.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await mastersService.listCategories(req.query.search as string | undefined);
    return sendSuccess(res, data);
  } catch (err) {
    next(err);
  }
});
categoriesRouter.post(
  '/',
  authenticate,
  authorize('admin'),
  validate({ body: createCategorySchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await mastersService.createCategory(req.body);
      return sendSuccess(res, data, 201);
    } catch (err) {
      next(err);
    }
  }
);
categoriesRouter.put(
  '/:id',
  authenticate,
  authorize('admin'),
  validate({ params: idParamSchema, body: updateCategorySchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await mastersService.updateCategory(Number(req.params.id), req.body);
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }
);

// Brands router (/api/v1/brands)
export const brandsRouter = Router();
brandsRouter.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const data = await mastersService.listBrands(req.query.search as string | undefined);
    return sendSuccess(res, data);
  } catch (err) {
    next(err);
  }
});
brandsRouter.post(
  '/',
  authenticate,
  authorize('admin'),
  validate({ body: createBrandSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await mastersService.createBrand(req.body);
      return sendSuccess(res, data, 201);
    } catch (err) {
      next(err);
    }
  }
);
brandsRouter.put(
  '/:id',
  authenticate,
  authorize('admin'),
  validate({ params: idParamSchema, body: updateBrandSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await mastersService.updateBrand(Number(req.params.id), req.body);
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }
);

// Units router (/api/v1/units)
export const unitsRouter = Router();
unitsRouter.get(
  '/',
  authenticate,
  authorize('admin', 'pharmacist', 'warehouse', 'cashier'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await mastersService.listUnits(req.query.search as string | undefined);
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }
);
unitsRouter.post(
  '/',
  authenticate,
  authorize('admin'),
  validate({ body: createUnitSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await mastersService.createUnit(req.body);
      return sendSuccess(res, data, 201);
    } catch (err) {
      next(err);
    }
  }
);
unitsRouter.put(
  '/:id',
  authenticate,
  authorize('admin'),
  validate({ params: idParamSchema, body: updateUnitSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await mastersService.updateUnit(Number(req.params.id), req.body);
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }
);

// Warehouses router (/api/v1/warehouses)
export const warehousesRouter = Router();
warehousesRouter.get(
  '/',
  authenticate,
  authorize('admin', 'pharmacist', 'warehouse', 'cashier'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await mastersService.listWarehouses({
        search: req.query.search as string | undefined,
        is_active: req.query.is_active as string | undefined,
      });
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }
);
warehousesRouter.post(
  '/',
  authenticate,
  authorize('admin'),
  validate({ body: createWarehouseSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await mastersService.createWarehouse(req.body);
      return sendSuccess(res, data, 201);
    } catch (err) {
      next(err);
    }
  }
);
warehousesRouter.put(
  '/:id',
  authenticate,
  authorize('admin'),
  validate({ params: idParamSchema, body: updateWarehouseSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const data = await mastersService.updateWarehouse(Number(req.params.id), req.body);
      return sendSuccess(res, data);
    } catch (err) {
      next(err);
    }
  }
);
