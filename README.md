# Krikbuzz Live

A real-time cricket match centre with AI-powered commentary, predictions, fan chat and match Q&A.

## Stack

- Next.js frontend (implementation phase pending)
- Node.js, Express 5 and TypeScript API
- PostgreSQL on Supabase, Prisma 7 with the PostgreSQL adapter
- Standard WebSockets for live ball delivery
- Gemini for AI features (later phase)

## Current implementation status

- [x] Supabase PostgreSQL schema and demo match provisioned
- [x] Express API foundation and health endpoints
- [x] Email/password signup and login with bcrypt and JWT
- [x] Server-side fan/admin role claims and middleware
- [x] Match listing and sequenced ball history endpoint
- [ ] Live ball simulator and WebSocket replay/fan-out
- [ ] Predictions and leaderboard
- [ ] Realtime fan chat and moderation
- [ ] AI commentary and grounded Ask the Match
- [ ] Responsive web client
- [ ] Deployment and contract/integration tests

## Environment

Copy `.env.example` to `.env` and configure:

- `DATABASE_URL`: Supabase PostgreSQL runtime connection string.
- `DIRECT_URL`: direct database connection for Prisma migrations.
- `JWT_SECRET`: random secret of at least 32 characters.
- `CORS_ORIGIN`: comma-separated allowed frontend origins.
- `GEMINI_API_KEY`: added in the AI phase.

Never commit `.env`, database passwords, JWT secrets or AI keys.

## Local development

```bash
npm install
npm run db:generate
npm run dev:api
```

API defaults to port 4000. Health: `GET /api/health`.

## API implemented so far

- `GET /api/health`
- `GET /api/health/ready`
- `POST /api/auth/signup` — `{ "email", "password", "name" }`
- `POST /api/auth/login` — `{ "email", "password" }`
- `GET /api/auth/me` — Bearer token required
- `GET /api/matches`
- `GET /api/matches/:id/balls?since=<seq>`

Signup always creates a `fan`. Admin privileges are never accepted from public request bodies; promote an administrator through a controlled database operation.

## Security notes

- Passwords are stored as bcrypt hashes.
- JWT secret is server-only and must be unique in production.
- All five Supabase public tables have Row Level Security enabled with no public policies; database access is intended to occur through the trusted API server.
- Use HTTPS in production and configure an exact CORS allowlist.
