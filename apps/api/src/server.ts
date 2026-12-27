import type { Server } from 'node:http';
import { createApp } from './app';
import { env } from './config/env';
import { connectDatabase, disconnectDatabase } from './db/prisma';
import { attachWebSocketHub } from './realtime/websocket';
import { startBallSimulator, stopBallSimulator } from './services/ball-simulator';

let server: Server | undefined;
let webSocketHub: ReturnType<typeof attachWebSocketHub> | undefined;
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

  const listeningServer = app.listen(env.PORT, () => {
    console.log(`[api] Krikbuzz Live API listening on http://localhost:${env.PORT}`);
  });
  server = listeningServer;
  webSocketHub = attachWebSocketHub(listeningServer);

  try {
    await startBallSimulator();
  } catch (error) {
    console.error('[simulator] Could not start the demo simulator:', error);
  }
}

async function shutdown(signal: string): Promise<void> {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`[api] Received ${signal}, shutting down gracefully...`);
  stopBallSimulator();
  try {
    if (webSocketHub) {
      const hub = webSocketHub;
      for (const client of hub.clients) client.close(1001, 'Server shutting down');
      await new Promise<void>((resolve) => setTimeout(resolve, 250));
      for (const client of hub.clients) client.terminate();
      await new Promise<void>((resolve) => hub.close(() => resolve()));
      webSocketHub = undefined;
    }
    if (server) {
      await new Promise<void>((resolve, reject) => {
        server?.close((err) => (err ? reject(err) : resolve()));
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
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
void startServer().catch((error) => {
  console.error('[api] Failed to start server:', error);
  process.exit(1);
});
