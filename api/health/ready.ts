import type { Request, Response } from 'express';
import { checkDatabaseHealth } from '../../apps/api/src/db/prisma';
import { env } from '../../apps/api/src/config/env';

export default async function handler(_req: Request, res: Response) {
  try {
    const dbHealth = await checkDatabaseHealth();
    return res.status(dbHealth.connected ? 200 : 503).json({
      status: dbHealth.connected ? 'ready' : 'unavailable',
      service: 'krikbuzz-live-api',
      environment: env.NODE_ENV,
      database: {
        status: dbHealth.connected ? 'connected' : 'disconnected',
        ...(dbHealth.latencyMs !== undefined ? { latencyMs: dbHealth.latencyMs } : {}),
      },
    });
  } catch {
    return res.status(503).json({
      status: 'unavailable',
      service: 'krikbuzz-live-api',
      database: { status: 'disconnected' },
    });
  }
}
