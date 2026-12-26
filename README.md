# Krikbuzz Live

A real-time cricket match centre with live scores, AI commentary, over predictions, fan chat and match Q&A.

## Project structure
- `apps/api` — Express 5, TypeScript, Prisma and WebSocket API.
- `prisma` — PostgreSQL schema, migration and seed.
- `web` — responsive static web application.
- `Dockerfile` / `render.yaml` — long-running API deployment blueprint.

## Implemented
- [x] Supabase PostgreSQL schema and seeded `demo` match
- [x] Signup/login with bcrypt and JWT; server-enforced fan/admin roles
- [x] Match list, scorecard and sequenced ball history
- [x] Persistent demo simulator and WebSocket replay/live fan-out
- [x] Over predictions, locking, scoring and leaderboard
- [x] Realtime chat with per-fan rate limiting and Gemini moderation
- [x] IP-based rate limits for authentication and AI match questions
- [x] Ask the Match with AI intent classification and database-grounded answers
- [x] Non-blocking AI commentary generation
- [x] Responsive broadcast-style web match centre with auth, scorecard, commentary, predictions, leaderboard, chat and Ask the Match
- [x] Installable PWA with an offline app shell and cached scorecard/delivery history
- [x] Prediction scoring unit tests and GitHub Actions CI
- [x] Docker image and Render blueprint for the long-running WebSocket API
- [ ] Production API provisioning, Redis multi-instance support and browser end-to-end tests

## Environment
Copy `.env.example` to `.env`. Configure `DATABASE_URL`, `DIRECT_URL`, a random `JWT_SECRET` (at least 32 characters), `CORS_ORIGIN` and `GEMINI_API_KEY`. Never commit `.env`. The dependency lockfile pins patched versions of the Prisma CLI's transitive `effect` and `mysql2` packages; CI runs `npm audit --audit-level=high`.

For the frontend, use the Settings control or `web/config.js` to set the public API URL. Never put database credentials, JWT secrets or Gemini keys in frontend configuration.

## Local development
```bash
npm ci
npm run db:generate
npm run db:migrate:deploy
npm run db:seed
npm run dev:api
```
Serve the frontend with `npx serve web`, then set its API URL to `http://localhost:4000`.

## Deploy
The static frontend is deployed from the `web/` directory on Vercel. The API uses a persistent WebSocket server and should run as a long-lived Node/Docker service, not as a Vercel serverless function.

To provision the API, create a Render Blueprint from `render.yaml`. Set:
- `DATABASE_URL`: Supabase runtime/pooler URL.
- `DIRECT_URL`: Supabase direct connection URL for migrations.
- `CORS_ORIGIN`: the exact Vercel main-branch frontend origin (and local origin only during development).
- `GEMINI_API_KEY`: a server-side Gemini key.

Render's free web service can sleep when idle, so use an always-on plan for reliable live match delivery and WebSocket availability. The API container runs the idempotent Prisma migration and seed before starting the server.

## API contract
- `GET /api/health` and `GET /api/health/ready`
- `POST /api/auth/signup`, `POST /api/auth/login`, `GET /api/auth/me`
- `GET /api/matches`, `GET /api/matches/:id/scorecard`, `GET /api/matches/:id/balls?since=<seq>`
- `POST /api/matches/:id/predictions`, `GET /api/matches/:id/leaderboard`
- `POST /api/matches/:id/chat`, `GET /api/matches/:id/chat`, `POST /api/matches/:id/ask`
- `POST /api/matches/:id/simulate` (admin only)
- WebSocket `/ws?matchId=<id>&since=<seq>`

## Admin setup
Signup creates fan accounts only. Promote a trusted account only after signup, using the Supabase SQL editor:
```sql
UPDATE public.users SET role = 'admin' WHERE email = 'trusted-admin@example.com';
```
Never expose admin promotion through a public endpoint.

## AI safety
Chat moderation fails closed when Gemini is unavailable. Ask the Match uses Gemini only to classify the question; numerical facts are calculated from stored deliveries. Commentary runs asynchronously after the ball is persisted and broadcast.

## Scaling
WebSocket fan-out, rate limiting and simulator coordination are single-process. Slow WebSocket consumers are disconnected at a bounded send-buffer threshold and can replay from their last sequence. Heartbeats remove dead connections, and shutdown closes upgraded sockets cleanly. Add Redis pub/sub, a shared rate limiter and simulator leader election before horizontal scaling. Redis pub/sub, a shared rate limiter and simulator leader election are required before horizontal scaling.


## Test accounts
There are no hard-coded demo passwords in the repository. Create a fan account through the Sign up flow. New accounts are always assigned the `fan` role. To test admin-only delivery simulation, promote a trusted test account through the Supabase SQL editor using the admin procedure in [ARCHITECTURE.md](./ARCHITECTURE.md).

## AI usage log
- **Ball commentary:** Gemini generates one short line from the persisted delivery fields only. The ball is stored and broadcast before the AI request runs.
- **Chat moderation:** Gemini classifies each submitted message. The API fails closed if moderation is unavailable and returns HTTP 422 for blocked messages.
- **Ask the Match:** Gemini classifies the question into a supported intent; scores and player totals are calculated from PostgreSQL records by application code. The model does not generate numerical match answers.
- **Model:** `gemini-3.5-flash-lite` by default, configurable with `GEMINI_MODEL`.
- **Secrets:** `GEMINI_API_KEY` is server-side only and must never be placed in `web/config.js` or committed to Git.
