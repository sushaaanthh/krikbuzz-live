# Krikbuzz Live

A real-time cricket match centre with AI-powered commentary, predictions, fan chat and match Q&A.

## Implemented
- [x] Supabase schema and seeded `demo` match
- [x] Express API, health and readiness endpoints
- [x] Signup/login with bcrypt and JWT; server-side fan/admin authorization
- [x] Match list, scorecard and sequenced ball history endpoint
- [x] Demo simulator (one delivery every 3 seconds) and WebSocket replay
- [x] Over predictions, locking, scoring and leaderboard
- [x] Realtime chat, 5 messages / 10 seconds rate limit and Gemini moderation
- [x] Ask the Match with Gemini intent classification and database-derived answers
- [x] Non-blocking Gemini commentary generation
- [x] Admin-only manual demo delivery endpoint
- [ ] Responsive web client
- [ ] Redis horizontal scaling, deployment and load tests

## Environment
Copy `.env.example` to `.env` and configure `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET` (at least 32 characters), `CORS_ORIGIN` and `GEMINI_API_KEY`. Never commit secrets.

## Local development
```bash
npm install
npm run db:generate
npm run db:migrate:deploy
npm run db:seed
npm run dev:api
```

## API contract
- `GET /api/health` → `{ "status": "ok" }`
- `POST /api/auth/signup`, `POST /api/auth/login`, `GET /api/auth/me`
- `GET /api/matches`, `GET /api/matches/:id/scorecard`
- `GET /api/matches/:id/balls?since=<seq>`
- `POST /api/matches/:id/predictions`, `GET /api/matches/:id/leaderboard`
- `POST /api/matches/:id/chat`, `GET /api/matches/:id/chat`
- `POST /api/matches/:id/ask`
- `POST /api/matches/:id/simulate` (admin only)
- WebSocket `/ws?matchId=<id>&since=<seq>`

## Admin setup
Signup creates fan accounts only. Promote a trusted account only after signup, using the Supabase SQL editor:
```sql
UPDATE public.users SET role = 'admin' WHERE email = 'trusted-admin@example.com';
```
Never expose admin promotion through a public endpoint.

## AI safety
Chat moderation fails closed if Gemini is unavailable. Ask the Match uses Gemini only to classify a question into supported intents; all numeric facts and answer text are computed from stored ball records. Unsupported questions are refused. Commentary runs asynchronously after each delivery is already persisted and broadcast.

## Reconnection and scaling
Clients join the match room before replay. Persisted balls are sent in ascending sequence batches; live balls arriving during replay are buffered and flushed afterward. The current WebSocket fan-out, chat rate limiter and simulator are single-process. Redis pub/sub, shared rate-limit storage and simulator leader election are required before horizontal scaling.
