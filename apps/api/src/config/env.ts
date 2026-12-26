import 'dotenv/config';
import { z } from 'zod';

const postgresUrlSchema = z
  .string()
  .trim()
  .min(1, 'Database URL cannot be empty')
  .refine(
    (value) => value.startsWith('postgresql://') || value.startsWith('postgres://'),
    'Must be a valid PostgreSQL connection string starting with postgresql:// or postgres://',
  );

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  CORS_ORIGIN: z.string().trim().min(1).default('http://localhost:3000'),
  DATABASE_URL: postgresUrlSchema,
  DIRECT_URL: z.preprocess(
    (value) => (typeof value === 'string' && value.trim() === '' ? undefined : value),
    postgresUrlSchema.optional(),
  ),
  DATABASE_SSL: z.enum(['true', 'false', 'auto']).default('auto'),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
});

export type Env = z.infer<typeof envSchema>;

function parseEnv(rawEnv: NodeJS.ProcessEnv): Env {
  const result = envSchema.safeParse(rawEnv);

  if (!result.success) {
    const formattedIssues = result.error.issues
      .map((issue) => `  - ${issue.path.join('.') || 'env'}: ${issue.message}`)
      .join('\n');

    throw new Error(`Invalid environment configuration:\n${formattedIssues}`);
  }

  return result.data;
}

export const env: Env = parseEnv(process.env);
