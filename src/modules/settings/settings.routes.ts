import { NextFunction, Request, Response, Router } from 'express';
import { RowDataPacket } from 'mysql2/promise';
import { z } from 'zod';
import { pool, withTransaction } from '../../config/db';
import { authenticate } from '../../middleware/authenticate';
import { authorize } from '../../middleware/authorize';
import { validate } from '../../middleware/validate';
import { sendSuccess } from '../../utils/response';

const updateSettingsSchema = z.object({
  tax_rate: z.coerce.number().min(0).max(100).optional(),
  expiry_alert_days: z.coerce.number().int().min(1).max(3650).optional(),
  settings: z.record(z.string().min(1).max(50), z.string().max(255)).optional(),
});

interface SettingRow extends RowDataPacket {
  setting_key: string;
  setting_value: string;
  updated_at: Date;
}

const router = Router();

router.get(
  '/',
  authenticate,
  authorize('admin', 'pharmacist', 'cashier'),
  async (_req: Request, res: Response, next: NextFunction) => {
    try {
      const [rows] = await pool.query<SettingRow[]>(
        `SELECT setting_key, setting_value, updated_at FROM app_settings ORDER BY setting_key ASC`
      );
      const map: Record<string, string> = {};
      for (const row of rows) {
        map[row.setting_key] = row.setting_value;
      }
      return sendSuccess(res, { settings: map, rows });
    } catch (error) {
      next(error);
    }
  }
);

router.put(
  '/',
  authenticate,
  authorize('admin'),
  validate({ body: updateSettingsSchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const entries: Array<[string, string]> = [];
      if (req.body.tax_rate !== undefined) {
        entries.push(['tax_rate', Number(req.body.tax_rate).toFixed(2)]);
      }
      if (req.body.expiry_alert_days !== undefined) {
        entries.push(['expiry_alert_days', String(req.body.expiry_alert_days)]);
      }
      if (req.body.settings) {
        for (const [k, v] of Object.entries(req.body.settings)) {
          entries.push([k, String(v)]);
        }
      }

      await withTransaction(async (conn) => {
        for (const [key, value] of entries) {
          await conn.query(
            `INSERT INTO app_settings (setting_key, setting_value)
             VALUES (?, ?)
             ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value)`,
            [key, value]
          );
        }
      });

      const [rows] = await pool.query<SettingRow[]>(
        `SELECT setting_key, setting_value, updated_at FROM app_settings ORDER BY setting_key ASC`
      );
      const map: Record<string, string> = {};
      for (const row of rows) {
        map[row.setting_key] = row.setting_value;
      }
      return sendSuccess(res, { settings: map, rows });
    } catch (error) {
      next(error);
    }
  }
);

export default router;
