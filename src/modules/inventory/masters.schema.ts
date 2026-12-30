import { z } from 'zod';

export const idParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});

export const createCategorySchema = z.object({
  name: z.string().trim().min(1, 'Category name is required').max(100),
  description: z.string().trim().max(255).optional().nullable(),
});

export const updateCategorySchema = createCategorySchema.partial();

export const createBrandSchema = z.object({
  name: z.string().trim().min(1, 'Brand name is required').max(100),
});

export const updateBrandSchema = createBrandSchema.partial();

export const createUnitSchema = z.object({
  code: z.string().trim().min(1, 'Unit code is required').max(20),
  name: z.string().trim().min(1, 'Unit name is required').max(50),
});

export const updateUnitSchema = createUnitSchema.partial();

export const createWarehouseSchema = z.object({
  code: z.string().trim().min(1, 'Warehouse code is required').max(20),
  name: z.string().trim().min(1, 'Warehouse name is required').max(100),
  address: z.string().trim().max(255).optional().nullable(),
  is_active: z.boolean().optional().default(true),
});

export const updateWarehouseSchema = createWarehouseSchema.partial();
