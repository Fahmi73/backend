import { z } from 'zod';

const roleEnum = z.enum(['admin', 'pharmacist', 'cashier', 'warehouse', 'customer']);

export const userIdParamSchema = z.object({
  id: z.coerce.number().int().positive(),
});

export const createUserSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3)
    .max(50)
    .regex(/^[a-zA-Z0-9._-]+$/),
  email: z.string().trim().email().max(120).optional().nullable(),
  password: z.string().min(8).max(100),
  full_name: z.string().trim().min(2).max(100),
  role: roleEnum,
  is_active: z.boolean().optional().default(true),
});

export const updateUserSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3)
    .max(50)
    .regex(/^[a-zA-Z0-9._-]+$/)
    .optional(),
  email: z.string().trim().email().max(120).optional().nullable(),
  password: z.string().min(8).max(100).optional(),
  full_name: z.string().trim().min(2).max(100).optional(),
  role: roleEnum.optional(),
  is_active: z.boolean().optional(),
});

export type CreateUserInput = z.infer<typeof createUserSchema>;
export type UpdateUserInput = z.infer<typeof updateUserSchema>;
