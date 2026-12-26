# Krikbuzz Live

A real-time cricket match centre with live scores, AI commentary, over predictions, fan chat and match Q&A.

## Project structure
- `apps/api` — Express 5, TypeScript, Prisma and WebSocket API.
- `prisma` — PostgreSQL schema, migration and seed.
- `web` — responsive static web application, deployable as a Vercel static project.

## Implemented
- [x] Supabase PostgreSQL schema and seeded `demo` match
- [x] Signup/login with bcrypt and JWT; server-enforced fan/admin roles
- [x] Match list, scorecard and sequenced ball history
- [x] Persistent demo simulator and WebSocket replay/live fan-out
- [x] Over predictions, locking, scoring and leaderboard
- [x] Realtime chat with rate limit and Gemini moderation
- [x] Ask the Match with AI intent classification and database-grounded answers
- [x] Non-blocking AI commentary generation
- [x] Responsive web match centre with auth, scorecard, commentary, predictions, leaderboard, chat and Ask the Match
- [x] Prediction scoring unit tests and GitHub Actions CI workflow
- [ ] Production API deployment, Redis multi-instance support and end-to-end tests

## Environment
Copy `.env.example` to `.env`. Configure `DATABASE_URL`, `DIRECT_URL`, a random `JWT_SECRET` (at least 32 characters), `CORS_ORIGIN` and `GEMINI_API_KEY`. Never commit `.env`.

For the frontend, edit `web/config.js` or use the Settings control to set the public API URL. Never put database credentials, JWT secrets or Gemini keys in frontend configuration.

## Local development
```bash
npm ci
npm run db:generate
npm run db:migrate:deploy
npm run db:seed
npm run dev:api
```
Serve the frontend with `npx serve web`, then set its API URL to `http://localhost:4000`.

## API contract
- `GET /api/health` and `GET /api/health/ready`
- `POST /api/auth/signup`, `POST /api/auth/login`, `GET /api/auth/me`
- `GET /api/matches`, `GET /api/matches/:id/scorecard`, `GET /api/matches/:id/balls?since=<seq>`
- `POST /api/matches/:id/predictions`, `GET /api/matches/:id/leaderboard`
- `POST /api/matches/:id/chat`, `GET /api/matches/:id/chat`, `POST /api/matches/:id/ask`
- `POST /api/matches/:id/simulate` (admin only)
- WebSocket `/ws?matchId=<id>&since=<seq>`

## AI safety
Chat moderation fails closed when Gemini is unavailable. Ask the Match uses Gemini only to classify the question; numerical facts are calculated from stored deliveries. Commentary runs asynchronously after the ball is persisted and broadcast.

## Scaling
WebSocket fan-out, rate limiting and simulator coordination are single-process. Redis pub/sub, a shared rate limiter and simulator leader election are required before horizontal scaling.