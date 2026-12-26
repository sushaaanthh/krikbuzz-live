# Krikbuzz Live

A real-time cricket match centre with AI-powered commentary, predictions, fan chat and match Q&A.

## Implemented

- [x] Supabase schema and seeded `demo` match
- [x] Express API, health and readiness endpoints
- [x] Signup/login with bcrypt and JWT; server-side fan/admin authorization
- [x] Match list and ball history replay endpoint
- [x] Demo simulator (one delivery every 3 seconds) and WebSocket replay
- [x] Over predictions, locking, scoring and leaderboard
- [x] Realtime chat, 5 messages / 10 seconds rate limit and Gemini moderation
- [x] Ask the Match with Gemini intent classification and database-derived answers
- [x] Non-blocking Gemini ball commentary generation
- [ ] Responsive web client
- [ ] Redis horizontal scaling, deployment and load tests

## Environment

Copy `.env.example` to `.env` and configure `DATABASE_URL`, `DIRECT_URL`, `JWT_SECRET` (at least 32 characters), `CORS_ORIGIN` and `GEMINI_API_KEY`. Never commit secrets.

## Local development

```bash
npm install
npm run db:generate
npm run dev:api
```

## API contract

- `GET /api/health` → `{ "status": "ok" }`
- `POST /api/auth/signup`, `POST /api/auth/login`, `GET /api/auth/me`
- `GET /api/matches`
- `GET /api/matches/:id/balls?since=<seq>`
- `POST /api/matches/:id/predictions`
- `GET /api/matches/:id/leaderboard`
- `POST /api/matches/:id/chat`, `GET /api/matches/:id/chat`
- `POST /api/matches/:id/ask`
- WebSocket `/ws?matchId=<id>&since=<seq>` emits ball, chat and commentary events.

## AI safety and grounding

Chat moderation fails closed if Gemini is unavailable: the message is neither persisted nor broadcast. Ask the Match uses Gemini only to classify the question into a fixed set of supported intents; all numeric facts and answer text are computed from persisted ball records. Unsupported questions are explicitly refused. Ball commentary runs asynchronously after each delivery has already been persisted and broadcast.

## Reconnection design

The WebSocket client joins its match room before replay begins. Live balls arriving during replay are buffered. Persisted balls are sent in ascending sequence batches, then buffered events above the replay cursor are flushed before switching to live delivery.

## Scaling note

WebSocket fan-out, chat rate limiting and simulator coordination are currently single-process. Redis pub/sub, shared rate-limit storage and cross-instance simulator leadership are required before horizontal scaling.
