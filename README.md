# Krikbuzz Live

Real-time cricket match centre with AI-powered commentary, predictions, fan chat and match Q&A.

## Implemented

- [x] Supabase schema and seeded `demo` match
- [x] Express API, health and readiness endpoints
- [x] Signup/login with bcrypt and JWT; server-side fan/admin authorization
- [x] Match list and ball history replay endpoint
- [x] Demo ball simulator (one delivery every 3 seconds)
- [x] WebSocket `/ws?matchId=demo&since=<seq>` with ordered replay then live stream
- [x] Over predictions, locking, unique per-user submission and scoring (10 exact / 3 adjacent)
- [x] Live leaderboard API
- [ ] Realtime fan chat, rate limiting and AI moderation
- [ ] AI commentary and grounded Ask the Match
- [ ] Responsive web client
- [ ] Redis horizontal scaling, deployment and load tests

## Environment

Copy `.env.example` to `.env` and configure `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET` (at least 32 characters), `CORS_ORIGIN` and later `GEMINI_API_KEY`. Never commit secrets.

## Local development

```bash
npm install
npm run db:generate
npm run dev:api
```

## API contract implemented

- `GET /api/health` → `{ "status": "ok" }`
- `GET /api/health/ready`
- `POST /api/auth/signup`, `POST /api/auth/login`, `GET /api/auth/me`
- `GET /api/matches`
- `GET /api/matches/:id/balls?since=<seq>`
- `POST /api/matches/:id/predictions` with `{ innings, over, bucket }`
- `GET /api/matches/:id/leaderboard`
- WebSocket `/ws?matchId=<id>&since=<seq>` emits sequenced ball messages.

## Reconnection design

A WebSocket client is registered before replay begins. Live deliveries received during replay are buffered. Persisted balls are sent in ascending sequence batches, then buffered events above the replay cursor are flushed before switching to live delivery.

## Scaling note

Current fan-out and simulator coordination are single-process. Redis pub/sub and cross-instance simulator leadership are required before horizontally scaling the API.
