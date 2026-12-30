import mysql, { Pool, PoolConnection, RowDataPacket } from 'mysql2/promise';
import { env } from './env';

export const pool: Pool = mysql.createPool({
  host: env.DB_HOST,
  port: env.DB_PORT,
  user: env.DB_USER,
  password: env.DB_PASSWORD,
  database: env.DB_NAME,
  connectionLimit: 10,
  namedPlaceholders: false,
  decimalNumbers: true,
  dateStrings: ['DATE'],
  waitForConnections: true,
  queueLimit: 0,
});

/**
 * Executes a callback inside a single MySQL ACID transaction.
 * Automatically commits on success, rolls back on any error, and always releases the connection.
 */
export async function withTransaction<T>(
  callback: (conn: PoolConnection) => Promise<T>
): Promise<T> {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await callback(conn);
    await conn.commit();
    return result;
  } catch (error) {
    try {
      await conn.rollback();
    } catch (rollbackErr) {
      console.error('Transaction rollback failed:', rollbackErr);
    }
    throw error;
  } finally {
    conn.release();
  }
}

export async function checkDbConnection(): Promise<boolean> {
  const [rows] = await pool.query<RowDataPacket[]>('SELECT 1 AS ok');
  return rows.length > 0 && rows[0].ok === 1;
}
