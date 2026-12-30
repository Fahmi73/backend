import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import test from 'node:test';
import bcrypt from 'bcryptjs';
import { Request, Response } from 'express';
import { app } from '../app';
import { authorize } from '../middleware/authorize';
import { errorHandler } from '../middleware/errorHandler';
import { loginSchema, registerSchema } from '../modules/auth/auth.schema';
import { createItemSchema } from '../modules/inventory/items.schema';
import {
  createAdjustmentSchema,
  createOpnameSchema,
  createReceiptSchema,
  createTransferSchema,
} from '../modules/inventory/stock.schema';
import { AppError } from '../utils/errors';

function createMockRes() {
  const res = {
    statusCode: 200,
    body: null as unknown,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  return res as unknown as Response & { statusCode: number; body: Record<string, unknown> };
}

test('Zod validation: auth login & register schemas', () => {
  assert.equal(loginSchema.safeParse({ username: 'admin', password: 'secret' }).success, true);
  assert.equal(loginSchema.safeParse({ email: 'a@b.com', password: 'secret' }).success, true);
  assert.equal(loginSchema.safeParse({ password: 'secret' }).success, false);

  assert.equal(
    registerSchema.safeParse({
      username: 'new_cust',
      email: 'cust@example.com',
      password: 'Password123',
      full_name: 'New Customer',
    }).success,
    true
  );
  assert.equal(
    registerSchema.safeParse({
      username: 'ab',
      email: 'bad-email',
      password: '123',
      full_name: 'X',
    }).success,
    false
  );
});

test('Zod validation: item max_stock >= min_stock and unit qty_in_base > 0', () => {
  const valid = createItemSchema.safeParse({
    code: 'MED-001',
    name: 'Paracetamol',
    category_id: 1,
    base_unit_id: 1,
    min_stock: 10,
    max_stock: 100,
    units: [{ unit_id: 1, qty_in_base: 10, sell_price: 5000, barcode: '89900001' }],
  });
  assert.equal(valid.success, true);

  const invalidMinMax = createItemSchema.safeParse({
    code: 'MED-002',
    name: 'Bad Stock Range',
    category_id: 1,
    base_unit_id: 1,
    min_stock: 50,
    max_stock: 10,
  });
  assert.equal(invalidMinMax.success, false);

  const invalidQtyInBase = createItemSchema.safeParse({
    code: 'MED-003',
    name: 'Bad Unit',
    category_id: 1,
    base_unit_id: 1,
    units: [{ unit_id: 1, qty_in_base: 0, sell_price: 5000 }],
  });
  assert.equal(invalidQtyInBase.success, false);
});

test('Zod validation: stock receipts, transfers, opnames, adjustments business rules', () => {
  assert.equal(
    createReceiptSchema.safeParse({
      warehouse_id: 1,
      supplier_name: 'PT Kimia Farma',
      idempotency_key: 'rcp-key-1',
      items: [{ item_id: 1, batch_no: 'B01', qty: 10, buy_price: 1000 }],
    }).success,
    true
  );

  // Transfer from === to must fail
  assert.equal(
    createTransferSchema.safeParse({
      from_warehouse_id: 1,
      to_warehouse_id: 1,
      items: [{ batch_id: 1, qty_base: 5 }],
    }).success,
    false
  );
  assert.equal(
    createTransferSchema.safeParse({
      from_warehouse_id: 1,
      to_warehouse_id: 2,
      items: [{ batch_id: 1, qty_base: 5 }],
    }).success,
    true
  );

  // Opname negative physical_qty must fail
  assert.equal(
    createOpnameSchema.safeParse({
      warehouse_id: 1,
      items: [{ batch_id: 1, physical_qty: -1 }],
    }).success,
    false
  );

  // Adjustment qty_change === 0 or missing reason must fail
  assert.equal(
    createAdjustmentSchema.safeParse({
      warehouse_id: 1,
      reason: 'Broken bottle',
      items: [{ batch_id: 1, qty_change: 0 }],
    }).success,
    false
  );
  assert.equal(
    createAdjustmentSchema.safeParse({
      warehouse_id: 1,
      reason: '',
      items: [{ batch_id: 1, qty_change: -2 }],
    }).success,
    false
  );
  assert.equal(
    createAdjustmentSchema.safeParse({
      warehouse_id: 1,
      reason: 'Damaged in storage',
      items: [{ batch_id: 1, qty_change: -2 }],
    }).success,
    true
  );
});

test('Middleware: errorHandler formats AppError, duplicate entry, and MySQL 3819 negative stock', () => {
  const req = {} as Request;
  const noop = () => undefined;

  const res1 = createMockRes();
  errorHandler(AppError.conflict('Out of stock', 'INSUFFICIENT_STOCK'), req, res1, noop);
  assert.equal(res1.statusCode, 409);
  assert.deepEqual(res1.body, {
    success: false,
    error: { code: 'INSUFFICIENT_STOCK', message: 'Out of stock', details: [] },
  });

  const res2 = createMockRes();
  errorHandler(
    { errno: 3819, code: 'ER_CHECK_CONSTRAINT_VIOLATED', sqlMessage: 'chk_no_negative_stock' },
    req,
    res2,
    noop
  );
  assert.equal(res2.statusCode, 409);
  assert.equal((res2.body.error as { code: string }).code, 'INSUFFICIENT_STOCK');

  const res3 = createMockRes();
  errorHandler({ errno: 1062, code: 'ER_DUP_ENTRY', sqlMessage: 'Duplicate' }, req, res3, noop);
  assert.equal(res3.statusCode, 409);
  assert.equal((res3.body.error as { code: string }).code, 'DUPLICATE_ENTRY');
});

test('Middleware: authorize enforces RBAC roles cleanly', () => {
  const guard = authorize('admin', 'warehouse');

  let err1: unknown = null;
  guard({ user: { role: 'cashier' } } as Request, {} as Response, (e?: unknown) => {
    err1 = e;
  });
  assert.ok(err1 instanceof AppError);
  assert.equal(err1.statusCode, 403);

  let err2: unknown = null;
  guard({ user: { role: 'warehouse' } } as Request, {} as Response, (e?: unknown) => {
    err2 = e;
  });
  assert.equal(err2, undefined);
});

test('Security & Integrity: no direct UPDATE stock_balances SET qty in backend source', () => {
  const srcDir = path.resolve(__dirname, '..');
  const violations: string[] = [];

  function walk(dir: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== 'tests') walk(fullPath);
      } else if (entry.name.endsWith('.ts')) {
        const content = fs.readFileSync(fullPath, 'utf8');
        if (/UPDATE\s+stock_balances\s+SET\s+[^;]*\bqty\s*=/i.test(content)) {
          violations.push(fullPath);
        }
      }
    }
  }
  walk(srcDir);
  assert.deepEqual(violations, []);
});

test('Seed SQL: all 5 demo account bcrypt hashes match their documented passwords', () => {
  const seedPath = path.resolve(__dirname, '../../../database/003_seed_data.sql');
  const sql = fs.readFileSync(seedPath, 'utf8');

  const expected: Array<[string, string]> = [
    ['admin', 'Admin123!'],
    ['pharmacist', 'Pharma123!'],
    ['warehouse', 'Ware123!'],
    ['cashier', 'Cashier123!'],
    ['customer', 'Customer123!'],
  ];

  for (const [username, plain] of expected) {
    const regex = new RegExp(`'${username}'\\s*,\\s*'[^']+'\\s*,\\s*'(\\$2[aby]\\$\\d{2}\\$[^']+)'`);
    const match = sql.match(regex);
    assert.ok(match, `Hash for '${username}' must exist in 003_seed_data.sql`);
    assert.equal(
      bcrypt.compareSync(plain, match[1]),
      true,
      `Password hash for '${username}' must match '${plain}'`
    );
  }
});

test('HTTP smoke: Express app enforces auth, validation, and 404 JSON envelope', async () => {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Unknown route returns standard JSON error envelope
    const r404 = await fetch(`${baseUrl}/api/v1/does-not-exist`);
    assert.equal(r404.status, 404);
    const b404 = (await r404.json()) as { success: boolean; error: { code: string } };
    assert.equal(b404.success, false);
    assert.equal(b404.error.code, 'ROUTE_NOT_FOUND');

    // 2. Protected routes reject unauthenticated requests with 401
    for (const protectedPath of [
      '/api/v1/auth/me',
      '/api/v1/users',
      '/api/v1/items/barcode/899000000001',
      '/api/v1/stock',
      '/api/v1/stock/batches',
      '/api/v1/stock/expiring',
      '/api/v1/stock/movements',
    ]) {
      const res = await fetch(`${baseUrl}${protectedPath}`);
      assert.equal(res.status, 401, `Expected 401 for ${protectedPath}`);
      const body = (await res.json()) as { success: boolean; error: { code: string } };
      assert.equal(body.success, false);
      assert.equal(body.error.code, 'UNAUTHORIZED');
    }

    // 3. Invalid login payload fails Zod validation (400) before hitting DB
    const rBadLogin = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: '' }),
    });
    assert.equal(rBadLogin.status, 400);
    const bBadLogin = (await rBadLogin.json()) as { success: boolean; error: { code: string } };
    assert.equal(bBadLogin.success, false);
    assert.equal(bBadLogin.error.code, 'VALIDATION_ERROR');
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});
