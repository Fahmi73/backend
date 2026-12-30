import { z } from 'zod';

const dateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const docIdParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});

export const createReceiptSchema = z.object({
  warehouse_id: z.coerce.number().int().positive(),
  supplier_name: z.string().trim().min(1, 'Supplier name is required').max(150),
  receipt_date: z.string().regex(dateRegex, 'receipt_date must be YYYY-MM-DD').optional(),
  notes: z.string().trim().max(255).optional().nullable(),
  idempotency_key: z.string().trim().min(1).max(64).optional().nullable(),
  items: z
    .array(
      z.object({
        item_id: z.coerce.number().int().positive(),
        batch_no: z.string().trim().min(1, 'batch_no is required').max(80),
        expiry_date: z
          .string()
          .regex(dateRegex, 'expiry_date must be YYYY-MM-DD')
          .optional()
          .nullable(),
        item_unit_id: z.coerce.number().int().positive().optional().nullable(),
        qty: z.coerce.number().int().positive('qty must be > 0'),
        buy_price: z.coerce.number().min(0, 'buy_price must be >= 0'),
      })
    )
    .min(1, 'At least one receipt item is required'),
});

export const createTransferSchema = z
  .object({
    from_warehouse_id: z.coerce.number().int().positive(),
    to_warehouse_id: z.coerce.number().int().positive(),
    transfer_date: z.string().regex(dateRegex, 'transfer_date must be YYYY-MM-DD').optional(),
    notes: z.string().trim().max(255).optional().nullable(),
    idempotency_key: z.string().trim().min(1).max(64).optional().nullable(),
    items: z
      .array(
        z.object({
          batch_id: z.coerce.number().int().positive(),
          qty_base: z.coerce.number().int().positive('qty_base must be > 0'),
        })
      )
      .min(1, 'At least one transfer item is required'),
  })
  .refine((data) => data.from_warehouse_id !== data.to_warehouse_id, {
    message: 'Source and destination warehouses must be different',
    path: ['to_warehouse_id'],
  });

export const createOpnameSchema = z.object({
  warehouse_id: z.coerce.number().int().positive(),
  opname_date: z.string().regex(dateRegex, 'opname_date must be YYYY-MM-DD').optional(),
  notes: z.string().trim().max(255).optional().nullable(),
  items: z
    .array(
      z.object({
        batch_id: z.coerce.number().int().positive(),
        physical_qty: z.coerce.number().int().min(0, 'physical_qty must be >= 0'),
        notes: z.string().trim().max(255).optional().nullable(),
      })
    )
    .min(1, 'At least one opname item is required'),
});

export const createAdjustmentSchema = z.object({
  warehouse_id: z.coerce.number().int().positive(),
  adjustment_date: z.string().regex(dateRegex, 'adjustment_date must be YYYY-MM-DD').optional(),
  reason: z.string().trim().min(3, 'Adjustment reason is required').max(255),
  idempotency_key: z.string().trim().min(1).max(64).optional().nullable(),
  items: z
    .array(
      z.object({
        batch_id: z.coerce.number().int().positive(),
        qty_change: z.coerce
          .number()
          .int()
          .refine((n) => n !== 0, { message: 'qty_change cannot be 0' }),
        notes: z.string().trim().max(255).optional().nullable(),
      })
    )
    .min(1, 'At least one adjustment item is required'),
});

export type CreateReceiptInput = z.infer<typeof createReceiptSchema>;
export type CreateTransferInput = z.infer<typeof createTransferSchema>;
export type CreateOpnameInput = z.infer<typeof createOpnameSchema>;
export type CreateAdjustmentInput = z.infer<typeof createAdjustmentSchema>;
