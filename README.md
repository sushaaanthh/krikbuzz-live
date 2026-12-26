# Krikbuzz Live

Real-time cricket match centre with AI, built with Node.js, Express, TypeScript, Supabase PostgreSQL, Prisma ORM, and Zod.

## Prerequisites

- Node.js 20+ (tested on Node.js v22.20.0)
- npm
- A Supabase PostgreSQL project (or local PostgreSQL instance)

## Environment Configuration

1. Copy the example environment file:

   ```bash
   cp .env.example .env
   ```

2. Populate `.env` with your Supabase PostgreSQL connection strings (never commit `.env`):

   - `DATABASE_URL`: Runtime pooled connection string. Use the Supabase **Session pooler** (`aws-0-<region>.pooler.supabase.com:5432`, user `postgres.<project-ref>`) or Transaction pooler (`6543` with `?pgbouncer=true`).
   - `DIRECT_URL`: Direct PostgreSQL connection string (`db.<project-ref>.supabase.co:5432`) used by Prisma CLI for migrations.
   - `PORT`: API port (defaults to `4000`).
   - `NODE_ENV`: `development`, `test`, or `production`.
   - `CORS_ORIGIN`: Allowed CORS origin (defaults to `http://localhost:3000`).
   - `DATABASE_SSL`: `auto` (default — enables TLS with `rejectUnauthorized: false` for non-localhost hosts and disables it for localhost), `true`, or `false`.
   - `DATABASE_POOL_MAX`: Maximum `pg` connection pool size (defaults to `10`).

All environment variables are validated on startup in `apps/api/src/config/env.ts` using Zod.

## Database Setup & Schema

The Prisma schema (`prisma/schema.prisma`) defines:

- **Enums**:
  - `UserRole`: `fan`, `admin`
  - `MatchStatus`: `upcoming`, `live`, `innings_break`, `completed`, `abandoned`
- **Models**:
  - `User`: Users (`email` unique)
  - `Match`: Cricket matches
  - `Ball`: Ball-by-ball deliveries linked to `Match` (unique `(matchId, seq)`)
  - `Prediction`: Over-level user predictions linked to `User` and `Match` (unique `(userId, matchId, innings, over)`)
  - `ChatMessage`: Match chat messages linked to `User` and `Match`

Prisma 7 configuration lives in `prisma.config.ts` and uses `DIRECT_URL` (falling back to `DATABASE_URL`) for migrations, while the runtime client (`apps/api/src/db/prisma.ts`) uses `@prisma/adapter-pg` with a `pg.Pool`.

## Migration Commands

Generate the Prisma Client types:

```bash
npm run db:generate
```

Validate the Prisma schema:

```bash
npm run db:validate
```

Apply existing versioned migrations (e.g., `prisma/migrations/20261226000000_init`) to your Supabase database:

```bash
npm run db:migrate:deploy
```

Create and apply a new migration during development after editing `prisma/schema.prisma`:

```bash
npm run db:migrate -- --name <migration_name>
```

Check migration status:

```bash
npm run db:migrate:status
```

> **Note:** Always use Prisma migrations (`migrate dev` / `migrate deploy`) rather than `db push` in shared or production environments.

## Seed Commands

Run the idempotent seed script (`prisma/seed.ts`) to ensure the `demo` match exists:

```bash
npm run db:seed
```

## Local Development

1. Install dependencies:

   ```bash
   npm install
   ```

2. Configure `.env` from `.env.example`.

3. Generate the Prisma Client and apply migrations:

   ```bash
   npm run db:generate
   npm run db:migrate:deploy
   npm run db:seed
   ```

4. Start the API development server:

   ```bash
   npm run dev:api
   ```

5. Verify the server and database health endpoints:

   - `GET http://localhost:4000/api/health` — returns API status and live PostgreSQL connectivity (`connected` / `disconnected`).
   - `GET http://localhost:4000/api/health/ready` — returns `200` when the database is reachable and `503` otherwise.

6. Type-check and build:

   ```bash
   npm run typecheck
   npm run build
   ```
