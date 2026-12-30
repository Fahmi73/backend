import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate';
import { authorize } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import {
  createAdjustmentHandler,
  createOpnameHandler,
  createReceiptHandler,
  createTransferHandler,
  getAdjustmentHandler,
  getLowStockAlertsHandler,
  getOpnameHandler,
  getOverStockAlertsHandler,
  getReceiptHandler,
  getStockSummaryHandler,
  getTransferHandler,
  listAdjustmentsHandler,
  listBatchesHandler,
  listExpiringBatchesHandler,
  listMovementsHandler,
  listOpnamesHandler,
  listReceiptsHandler,
  listTransfersHandler,
  postOpnameHandler,
} from './stock.controller';
import {
  createAdjustmentSchema,
  createOpnameSchema,
  createReceiptSchema,
  createTransferSchema,
  docIdParamSchema,
} from './stock.schema';

const router = Router();

router.use(authenticate);

// P0: Stock Overview, Alerts, Batches & Expiring
router.get('/', authorize('admin', 'pharmacist', 'warehouse'), getStockSummaryHandler);
router.get('/alerts/low', authorize('admin', 'pharmacist', 'warehouse'), getLowStockAlertsHandler);
router.get('/alerts/over', authorize('admin', 'pharmacist', 'warehouse'), getOverStockAlertsHandler);
router.get('/batches', authorize('admin', 'pharmacist', 'warehouse'), listBatchesHandler);
router.get(
  '/expiring',
  authorize('admin', 'pharmacist', 'warehouse', 'cashier'),
  listExpiringBatchesHandler
);

// P0: Stock Receipts
router.get('/receipts', authorize('admin', 'warehouse', 'pharmacist'), listReceiptsHandler);
router.get(
  '/receipts/:id',
  authorize('admin', 'warehouse', 'pharmacist'),
  validate({ params: docIdParamSchema }),
  getReceiptHandler
);
router.post(
  '/receipts',
  authorize('admin', 'warehouse', 'pharmacist'),
  validate({ body: createReceiptSchema }),
  createReceiptHandler
);

// P1: Stock Transfers
router.get('/transfers', authorize('admin', 'warehouse', 'pharmacist'), listTransfersHandler);
router.get(
  '/transfers/:id',
  authorize('admin', 'warehouse', 'pharmacist'),
  validate({ params: docIdParamSchema }),
  getTransferHandler
);
router.post(
  '/transfers',
  authorize('admin', 'warehouse'),
  validate({ body: createTransferSchema }),
  createTransferHandler
);

// P1: Stock Opnames
router.get('/opnames', authorize('admin', 'warehouse', 'pharmacist'), listOpnamesHandler);
router.get(
  '/opnames/:id',
  authorize('admin', 'warehouse', 'pharmacist'),
  validate({ params: docIdParamSchema }),
  getOpnameHandler
);
router.post(
  '/opnames',
  authorize('admin', 'warehouse', 'pharmacist'),
  validate({ body: createOpnameSchema }),
  createOpnameHandler
);
router.post(
  '/opnames/:id/post',
  authorize('admin', 'pharmacist', 'warehouse'),
  validate({ params: docIdParamSchema }),
  postOpnameHandler
);

// P1: Stock Adjustments
router.get('/adjustments', authorize('admin', 'pharmacist', 'warehouse'), listAdjustmentsHandler);
router.get(
  '/adjustments/:id',
  authorize('admin', 'pharmacist', 'warehouse'),
  validate({ params: docIdParamSchema }),
  getAdjustmentHandler
);
router.post(
  '/adjustments',
  authorize('admin', 'pharmacist'),
  validate({ body: createAdjustmentSchema }),
  createAdjustmentHandler
);

// P1: Stock Movement Ledger
router.get('/movements', authorize('admin', 'pharmacist', 'warehouse'), listMovementsHandler);

export default router;
