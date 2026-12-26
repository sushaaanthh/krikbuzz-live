# Krikbuzz Live

A real-time cricket match centre with AI-powered commentary, predictions, fan chat and match Q&A.

## Stack

- Node.js, Express 5 and TypeScript API
- PostgreSQL on Supabase, Prisma 7 with PostgreSQL adapter
- Standard WebSockets for live ball delivery
- Next.js frontend (implementation phase pending)
- Gemini AI (implementation phase pending)

## Implemented

- [x] Supabase schema and seeded `demo` match
- [x] Express API and health/readiness endpoints
- [x] Signup/login with bcrypt and JWT
- [x] Server-enforced fan/admin authorization middleware
- [x] Match list and ball history replay endpoint
- [x] Demo ball simulator (one delivery every 3 seconds)
- [x] WebSocket `/ws?matchId=demo&since=<seq>` with ordered replay then live stream
- [ ] Predictions, scoring and leaderboard
- [ ] Realtime chat, rate limiting and AI moderation
- [ ] AI commentary and grounded Ask the Match
- [ ] Responsive web client
- [ ] Production deployment and load tests

## Environment

Copy `.env.example` to `.env` and configure `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET` (at least 32 characters), `CORS_ORIGIN` and later `GEMINI_API_KEY`. Never commit secrets.

## Local development

```bash
npm install
npm run db:generate
npm run dev:api
```

The API defaults to port 4000. The demo simulator runs inside the API process and persists every delivery in PostgreSQL. Keep exactly one simulator-enabled API instance until Redis-backed leader coordination is added.

## API contract implemented

- `GET /api/health` → `{ "status": "ok" }`
- `GET /api/health/ready` → database readiness
- `POST /api/auth/signup` → `{ email, password, name }`
- `POST /api/auth/login` → `{ email, password }`
- `GET /api/auth/me` → authenticated profile
- `GET /api/matches`
- `GET /api/matches/:id/balls?since=<seq>`
- WebSocket `/ws?matchId=<id>&since=<seq>` emits `{ "type": "ball", "seq": number, "ball": {...} }`

Signup always creates a fan. Promote admins only through a trusted database operation; never accept role from public signup input.

## Reconnection design

A WebSocket client is registered in its match room before replay begins. Live deliveries received during replay are buffered. The server reads persisted balls in ascending sequence batches, sends them first, then flushes buffered events above the replay cursor before switching the connection to live delivery. The unique database constraint on `(match_id, seq)` prevents duplicate sequence numbers.

## Scaling note

The current WebSocket fan-out is single-process. Redis pub/sub and cross-instance simulator leadership are planned before horizontal scaling. Do not run multiple simulator instances against the same demo match until leader coordination is implemented.
