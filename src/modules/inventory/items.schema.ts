import { z } from 'zod';

const drugClassEnum = z.enum([
  'free',
  'limited_free',
  'prescription',
  'narcotic_psychotropic',
  'non_drug',
]);

export const itemUnitInputSchema = z.object({
  id: z.coerce.number().int().positive().optional(),
  unit_id: z.coerce.number().int().positive(),
  qty_in_base: z.coerce.number().int().positive('qty_in_base must be > 0'),
  barcode: z.string().trim().min(1).max(100).optional().nullable(),
  sell_price: z.coerce.number().min(0, 'sell_price must be >= 0'),
  is_default_sale: z.boolean().optional().default(false),
});

export const createItemSchema = z
  .object({
    code: z.string().trim().min(1, 'Item code is required').max(50),
    name: z.string().trim().min(1, 'Item name is required').max(150),
    generic_name: z.string().trim().max(150).optional().nullable(),
    description: z.string().trim().max(2000).optional().nullable(),
    image_url: z.string().trim().max(255).optional().nullable(),
    category_id: z.coerce.number().int().positive(),
    brand_id: z.coerce.number().int().positive().optional().nullable(),
    base_unit_id: z.coerce.number().int().positive(),
    drug_class: drugClassEnum.optional().default('free'),
    buy_price: z.coerce.number().min(0).optional().default(0),
    min_stock: z.coerce.number().int().min(0).optional().default(0),
    max_stock: z.coerce.number().int().min(0).optional().default(0),
    is_active: z.boolean().optional().default(true),
    units: z.array(itemUnitInputSchema).min(1).optional(),
  })
  .refine((data) => data.max_stock >= data.min_stock, {
    message: 'max_stock must be greater than or equal to min_stock',
    path: ['max_stock'],
  });

export const updateItemSchema = z.object({
  code: z.string().trim().min(1).max(50).optional(),
  name: z.string().trim().min(1).max(150).optional(),
  generic_name: z.string().trim().max(150).optional().nullable(),
  description: z.string().trim().max(2000).optional().nullable(),
  image_url: z.string().trim().max(255).optional().nullable(),
  category_id: z.coerce.number().int().positive().optional(),
  brand_id: z.coerce.number().int().positive().optional().nullable(),
  base_unit_id: z.coerce.number().int().positive().optional(),
  drug_class: drugClassEnum.optional(),
  buy_price: z.coerce.number().min(0).optional(),
  min_stock: z.coerce.number().int().min(0).optional(),
  max_stock: z.coerce.number().int().min(0).optional(),
  is_active: z.boolean().optional(),
  units: z.array(itemUnitInputSchema).min(1).optional(),
});

export const itemIdParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});

export const barcodeParamSchema = z.object({
  code: z.string().trim().min(1, 'Barcode is required').max(100),
});

export type CreateItemInput = z.infer<typeof createItemSchema>;
export type UpdateItemInput = z.infer<typeof updateItemSchema>;
export type ItemUnitInput = z.infer<typeof itemUnitInputSchema>;
