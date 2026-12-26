import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '@prisma/client';
import { Pool, type PoolConfig } from 'pg';
import { env } from '../config/env';

type GlobalForPrisma = typeof globalThis & {
  __krikbuzzPool?: Pool;
  __krikbuzzPrisma?: PrismaClient;
};

const globalForPrisma = globalThis as GlobalForPrisma;

function resolveSslConfig(connectionString: string, sslMode: typeof env.DATABASE_SSL): PoolConfig['ssl'] {
  if (sslMode === 'false') {
    return false;
  }

  if (sslMode === 'true') {
    return { rejectUnauthorized: false };
  }

  try {
    const parsedUrl = new URL(connectionString);
    const isLocalHost =
      parsedUrl.hostname === 'localhost' ||
      parsedUrl.hostname === '127.0.0.1' ||
      parsedUrl.hostname === '::1';

    return isLocalHost ? false : { rejectUnauthorized: false };
  } catch {
    return { rejectUnauthorized: false };
  }
}

function createPool(): Pool {
  const poolInstance = new Pool({
    connectionString: env.DATABASE_URL,
    max: env.DATABASE_POOL_MAX,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    ssl: resolveSslConfig(env.DATABASE_URL, env.DATABASE_SSL),
  });

  poolInstance.on('error', (error: Error) => {
    console.error('[db] Unexpected idle PostgreSQL client error:', error.message);
  });

  return poolInstance;
}

function createPrismaClient(pgPool: Pool): PrismaClient {
  const adapter = new PrismaPg(pgPool);

  return new PrismaClient({
    adapter,
    log: env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });
}

export const pool: Pool = globalForPrisma.__krikbuzzPool ?? createPool();
export const prisma: PrismaClient =
  globalForPrisma.__krikbuzzPrisma ?? createPrismaClient(pool);

if (env.NODE_ENV !== 'production') {
  globalForPrisma.__krikbuzzPool = pool;
  globalForPrisma.__krikbuzzPrisma = prisma;
}

export interface DatabaseHealth {
  connected: boolean;
  latencyMs?: number;
  error?: string;
}

/**
 * Verifies database connectivity by executing a lightweight SELECT 1 query.
 */
export async function checkDatabaseHealth(): Promise<DatabaseHealth> {
  const startedAt = Date.now();
  try {
    await prisma.$queryRaw`SELECT 1`;
    return {
      connected: true,
      latencyMs: Date.now() - startedAt,
    };
  } catch (error) {
    return {
      connected: false,
      latencyMs: Date.now() - startedAt,
      error: error instanceof Error ? error.message : 'Unknown database error',
    };
  }
}

/**
 * Explicitly establishes and verifies the initial database connection.
 */
export async function connectDatabase(): Promise<void> {
  await prisma.$connect();
  await prisma.$queryRaw`SELECT 1`;
}

/**
 * Gracefully closes the Prisma client and underlying PostgreSQL connection pool.
 */
export async function disconnectDatabase(): Promise<void> {
  await prisma.$disconnect();
  if (!pool.ending && !pool.ended) {
    await pool.end();
  }
}
