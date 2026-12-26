import { Router } from 'express';
import { env } from '../config/env';
import { checkDatabaseHealth } from '../db/prisma';

export const healthRouter = Router();

healthRouter.get('/health', async (_req, res) => {
  const dbHealth = await checkDatabaseHealth();

  res.status(200).json({
    status: 'ok',
    service: 'krikbuzz-live-api',
    environment: env.NODE_ENV,
    timestamp: new Date().toISOString(),
    database: {
      status: dbHealth.connected ? 'connected' : 'disconnected',
      ...(dbHealth.latencyMs !== undefined ? { latencyMs: dbHealth.latencyMs } : {}),
      ...(!dbHealth.connected && env.NODE_ENV !== 'production' && dbHealth.error
        ? { error: dbHealth.error }
        : {}),
    },
  });
});

healthRouter.get('/health/ready', async (_req, res) => {
  const dbHealth = await checkDatabaseHealth();

  res.status(dbHealth.connected ? 200 : 503).json({
    status: dbHealth.connected ? 'ready' : 'unavailable',
    database: {
      status: dbHealth.connected ? 'connected' : 'disconnected',
      ...(dbHealth.latencyMs !== undefined ? { latencyMs: dbHealth.latencyMs } : {}),
    },
  });
});
