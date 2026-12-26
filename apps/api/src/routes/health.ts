import { Router } from 'express';
import { env } from '../config/env';
import { checkDatabaseHealth } from '../db/prisma';

export const healthRouter = Router();

// Required contract: keep this response minimal and stable for external evaluators.
healthRouter.get('/health', (_req, res) => {
  res.status(200).json({ status: 'ok' });
});

healthRouter.get('/health/ready', async (_req, res) => {
  const dbHealth = await checkDatabaseHealth();
  res.status(dbHealth.connected ? 200 : 503).json({
    status: dbHealth.connected ? 'ready' : 'unavailable',
    service: 'krikbuzz-live-api',
    environment: env.NODE_ENV,
    database: {
      status: dbHealth.connected ? 'connected' : 'disconnected',
      ...(dbHealth.latencyMs !== undefined ? { latencyMs: dbHealth.latencyMs } : {}),
    },
  });
});
