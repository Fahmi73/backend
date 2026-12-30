import { NextFunction, Request, Response } from 'express';
import { sendSuccess } from '../../utils/response';
import * as stockService from './stock.service';

export async function getStockSummaryHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const { items, meta } = await stockService.getStockSummary(
      req.query as Record<string, unknown>
    );
    return sendSuccess(res, items, 200, meta);
  } catch (err) {
    next(err);
  }
}

export async function getLowStockAlertsHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const { items, meta } = await stockService.getStockSummary({
      ...(req.query as Record<string, unknown>),
      status: 'LOW',
    });
    return sendSuccess(res, items, 200, meta);
  } catch (err) {
    next(err);
  }
}

export async function getOverStockAlertsHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const { items, meta } = await stockService.getStockSummary({
      ...(req.query as Record<string, unknown>),
      status: 'OVER',
    });
    return sendSuccess(res, items, 200, meta);
  } catch (err) {
    next(err);
  }
}

export async function listBatchesHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const { items, meta } = await stockService.listBatches(req.query as Record<string, unknown>);
    return sendSuccess(res, items, 200, meta);
  } catch (err) {
    next(err);
  }
}

export async function listExpiringBatchesHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const { items, alert_days, meta } = await stockService.listExpiringBatches(
      req.query as Record<string, unknown>
    );
    return sendSuccess(res, { alert_days, items }, 200, meta);
  } catch (err) {
    next(err);
  }
}

export async function listReceiptsHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const { items, meta } = await stockService.listReceipts(req.query as Record<string, unknown>);
    return sendSuccess(res, items, 200, meta);
  } catch (err) {
    next(err);
  }
}

export async function getReceiptHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await stockService.getReceiptById(Number(req.params.id));
    return sendSuccess(res, data);
  } catch (err) {
    next(err);
  }
}

export async function createReceiptHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const { receipt, idempotent } = await stockService.createReceipt(req.body, req.user!.userId);
    return sendSuccess(res, receipt, idempotent ? 200 : 201);
  } catch (err) {
    next(err);
  }
}

export async function listTransfersHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const { items, meta } = await stockService.listTransfers(req.query as Record<string, unknown>);
    return sendSuccess(res, items, 200, meta);
  } catch (err) {
    next(err);
  }
}

export async function getTransferHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await stockService.getTransferById(Number(req.params.id));
    return sendSuccess(res, data);
  } catch (err) {
    next(err);
  }
}

export async function createTransferHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const { transfer, idempotent } = await stockService.createTransfer(req.body, req.user!.userId);
    return sendSuccess(res, transfer, idempotent ? 200 : 201);
  } catch (err) {
    next(err);
  }
}

export async function listOpnamesHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const { items, meta } = await stockService.listOpnames(req.query as Record<string, unknown>);
    return sendSuccess(res, items, 200, meta);
  } catch (err) {
    next(err);
  }
}

export async function getOpnameHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await stockService.getOpnameById(Number(req.params.id));
    return sendSuccess(res, data);
  } catch (err) {
    next(err);
  }
}

export async function createOpnameHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await stockService.createOpname(req.body, req.user!.userId);
    return sendSuccess(res, data, 201);
  } catch (err) {
    next(err);
  }
}

export async function postOpnameHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await stockService.postOpname(Number(req.params.id), req.user!.userId);
    return sendSuccess(res, data, 200);
  } catch (err) {
    next(err);
  }
}

export async function listAdjustmentsHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const { items, meta } = await stockService.listAdjustments(
      req.query as Record<string, unknown>
    );
    return sendSuccess(res, items, 200, meta);
  } catch (err) {
    next(err);
  }
}

export async function getAdjustmentHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const data = await stockService.getAdjustmentById(Number(req.params.id));
    return sendSuccess(res, data);
  } catch (err) {
    next(err);
  }
}

export async function createAdjustmentHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const { adjustment, idempotent } = await stockService.createAdjustment(
      req.body,
      req.user!.userId
    );
    return sendSuccess(res, adjustment, idempotent ? 200 : 201);
  } catch (err) {
    next(err);
  }
}

export async function listMovementsHandler(req: Request, res: Response, next: NextFunction) {
  try {
    const { items, meta } = await stockService.listMovements(req.query as Record<string, unknown>);
    return sendSuccess(res, items, 200, meta);
  } catch (err) {
    next(err);
  }
}
