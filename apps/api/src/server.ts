import type { Server } from 'node:http';
import { createApp } from './app';
import { env } from './config/env';
import { connectDatabase, disconnectDatabase } from './db/prisma';

let server: Server | undefined;
let isShuttingDown = false;

async function startServer(): Promise<void> {
  const app = createApp();

  try {
    await connectDatabase();
    console.log('[db] Connected to PostgreSQL');
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.warn(`[db] Initial database connection check failed: ${message}`);
  }

  server = app.listen(env.PORT, () => {
    console.log(`[api] Krikbuzz Live API listening on http://localhost:${env.PORT}`);
  });
}

async function shutdown(signal: string): Promise<void> {
  if (isShuttingDown) {
    return;
  }
  isShuttingDown = true;
  console.log(`[api] Received ${signal}, shutting down gracefully...`);

  try {
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server?.close((err) => {
          if (err) {
            reject(err);
            return;
          }
          resolve();
        });
      });
    }
    await disconnectDatabase();
    console.log('[api] Shutdown complete.');
    process.exit(0);
  } catch (error) {
    console.error('[api] Error during shutdown:', error);
    process.exit(1);
  }
}

process.on('SIGINT', () => {
  void shutdown('SIGINT');
});

process.on('SIGTERM', () => {
  void shutdown('SIGTERM');
});

void startServer().catch((error) => {
  console.error('[api] Failed to start server:', error);
  process.exit(1);
});
