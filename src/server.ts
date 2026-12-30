import { app } from './app';
import { checkDbConnection, pool } from './config/db';
import { env } from './config/env';

async function start() {
  try {
    await checkDbConnection();
    console.log(`[db] Connected to MySQL (${env.DB_HOST}:${env.DB_PORT}/${env.DB_NAME})`);
  } catch (err) {
    console.warn(
      `[db] Initial MySQL connection warning (${env.DB_HOST}:${env.DB_PORT}/${env.DB_NAME}):`,
      err instanceof Error ? err.message : err
    );
  }

  const server = app.listen(env.PORT, () => {
    console.log(`[api] Pharmacy Management System API listening on http://localhost:${env.PORT}`);
  });

  const shutdown = async (signal: string) => {
    console.log(`[api] Received ${signal}, shutting down gracefully...`);
    server.close(async () => {
      await pool.end();
      process.exit(0);
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

start();
