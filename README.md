# Krikbuzz Live

A mobile-first cricket match centre for live scores, ball-by-ball updates, AI commentary, over predictions, leaderboards, fan chat and match Q&A.

**Live application:** https://krikbuzz-live-web-chi.vercel.app/  
**Source code:** https://github.com/sushaaanthh/krikbuzz-live

## Overview

Krikbuzz Live brings match information and fan participation into one responsive interface. Fans can follow scorecards and delivery history, predict the next over's run range, compete on a leaderboard, chat with other fans and ask questions about recorded match events.

## Features

- Live match list, innings scorecard, run rate, wickets and ball-by-ball history.
- Ordered delivery events with WebSocket live fan-out and replay support on reconnect.
- Short AI-generated delivery commentary, requested asynchronously after a delivery is stored.
- Over-run predictions with scoring and a match leaderboard.
- Authenticated fan chat with per-user rate limiting and AI moderation.
- Ask the Match: Gemini classifies the question; factual answers are calculated from stored match data.
- Signup/login using bcrypt password hashing and JWT authentication. New signups are assigned the fan role.
- Installable PWA with an offline app shell and previously cached match information.

## Technology

- **Frontend:** HTML, CSS, JavaScript and Progressive Web App features.
- **Backend:** Node.js, Express 5 and TypeScript.
- **Database:** Supabase PostgreSQL, Prisma ORM and PostgreSQL driver adapter.
- **Realtime:** WebSockets using the `ws` package.
- **AI:** Google Gemini API for commentary, chat moderation and question-intent classification.
- **Validation/security:** Zod, bcrypt, JWT, role checks, CORS and rate limiting.
- **Hosting:** Vercel static frontend, Render persistent API service, Supabase PostgreSQL.

## Architecture

```mermaid
flowchart LR
  Fan[Fan browser / PWA] -->|HTTPS| Web[Static web client on Vercel]
  Web -->|REST API| API[Express API on Render]
  Fan <-->|WebSocket| API
  API --> DB[(Supabase PostgreSQL)]
  Sim[Persistent ball simulator] --> DB
  Sim --> API
  API --> Gemini[Gemini API]
  Sim --> Gemini
```

The API is a long-running Node.js service. The simulator and WebSocket hub rely on process-level state, so the API must run as a persistent service rather than a stateless serverless function. See [ARCHITECTURE.md](./ARCHITECTURE.md) for the system diagram, data model, event flow, security boundaries and scaling trade-offs.

## Repository structure

- `apps/api/src/app.ts` — Express application and route registration.
- `apps/api/src/server.ts` — persistent HTTP/WebSocket server and simulator lifecycle.
- `apps/api/src/routes/` — health, authentication, match, prediction, chat and Ask the Match endpoints.
- `apps/api/src/realtime/` — WebSocket connections, replay and broadcast.
- `apps/api/src/services/` — ball simulator and Gemini integrations.
- `apps/api/src/domain/` — scorecard and prediction business logic.
- `prisma/` — Prisma schema, migrations and seed data.
- `web/` — responsive frontend, PWA manifest, service worker and browser configuration.
- `tests/` — automated unit tests.
- `Dockerfile` and `render.yaml` — container and Render service configuration.

## Local setup

### Requirements

- Node.js 22 or a compatible current LTS release
- npm
- Supabase PostgreSQL (or a compatible PostgreSQL database)
- Gemini API key for AI-powered features

### Installation

```bash
git clone https://github.com/sushaaanthh/krikbuzz-live.git
cd krikbuzz-live
npm ci
cp .env.example .env
```

Configure the values in `.env`:

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Runtime PostgreSQL connection string |
| `DIRECT_URL` | Direct database connection used for migrations |
| `JWT_SECRET` | Unique random secret of at least 32 characters |
| `JWT_EXPIRES_IN` | Authentication token lifetime |
| `CORS_ORIGIN` | Comma-separated allowed frontend origins |
| `GEMINI_API_KEY` | Server-side Gemini API key |
| `GEMINI_MODEL` | Optional Gemini model override |
| `DATABASE_SSL` | Enable SSL for PostgreSQL |
| `DATABASE_POOL_MAX` | Maximum PostgreSQL connection pool size |
| `PORT` | Local API port |

Then generate Prisma Client, deploy migrations, seed the demo match and start the API:

```bash
npm run db:generate
npm run db:migrate:deploy
npm run db:seed
npm run dev:api
```

In a second terminal, serve the frontend:

```bash
npx serve web
```

For local development, set the frontend API base URL to `http://localhost:4000`. The committed [`.env.example`](./.env.example) contains placeholders only. Never commit `.env` or put server credentials in frontend configuration.

## API contract

Protected endpoints require a valid Bearer token.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/health` | Basic API health check |
| GET | `/api/health/ready` | API and database readiness |
| POST | `/api/auth/signup` | Create a fan account |
| POST | `/api/auth/login` | Authenticate and receive a JWT |
| GET | `/api/auth/me` | Return the authenticated user |
| GET | `/api/matches` | List matches |
| GET | `/api/matches/:id/scorecard` | Get match scorecard |
| GET | `/api/matches/:id/balls?since=<seq>` | Get deliveries after a sequence |
| POST | `/api/matches/:id/predictions` | Submit a next-over prediction |
| GET | `/api/matches/:id/leaderboard` | Get prediction leaderboard |
| POST | `/api/matches/:id/chat` | Submit a moderated chat message |
| GET | `/api/matches/:id/chat` | Get recent chat messages |
| POST | `/api/matches/:id/ask` | Ask a match question |
| POST | `/api/matches/:id/simulate` | Admin-only manual demo delivery simulation |
| WS | `/ws?matchId=<id>&since=<seq>` | Live delivery updates and replay |

The basic health endpoint returns `{ "status": "ok" }`. Readiness checks the database and returns HTTP 503 when the database is unavailable.

## Test accounts and roles

There are no hard-coded public test credentials in the repository. Create an account through the application's **Sign up** flow. New accounts are assigned the fan role; clients cannot choose the admin role.

To test the admin-only simulator endpoint, create a trusted account and promote it manually in the Supabase SQL editor:

```sql
UPDATE public.users
SET role = 'admin'
WHERE email = 'trusted-admin@example.com';
```

Replace the example email with the account you created. Do not expose admin promotion through a public endpoint or commit account credentials.

## Tests and verification

Run the repository checks:

```bash
npm run check
```

This runs Prisma schema validation, TypeScript type-checking and the Node test suite. The current automated unit tests cover prediction run buckets, invalid run totals and prediction scoring.

Suggested deployment smoke checks:

- `GET /api/health` returns HTTP 200.
- `GET /api/health/ready` reports database readiness.
- Signup and login work with a newly created account.
- Match list, scorecard and ball history load.
- Prediction submission and leaderboard work.
- Chat moderation and Ask the Match respond when Gemini is configured.
- The frontend loads in a private/incognito browser window.

A successful deployment build does not by itself prove every integration works. Record actual test dates and results when performing a release check.

## AI usage log

- **Delivery commentary:** Gemini generates a short line from persisted delivery context. Delivery persistence and broadcast do not wait for the commentary request.
- **Chat moderation:** Gemini classifies submitted text before it is saved. If moderation is unavailable, the API fails closed and does not accept the message.
- **Ask the Match:** Gemini classifies a question into a supported intent. Numerical answers are calculated by application code from PostgreSQL records; Gemini is not treated as the source of match statistics.
- **Model configuration:** the model is configured through `GEMINI_MODEL`; the API key remains server-side.
- **Data boundary:** database credentials, JWT secrets and environment secrets are not placed in browser code or sent to the model.

## Security

- Passwords are hashed with bcrypt; plaintext passwords are not stored.
- JWTs are signed using a server-side secret.
- Signup always assigns the fan role.
- The admin simulator route requires authentication and the admin role.
- Request bodies are validated with Zod.
- Authentication, chat and AI question endpoints have rate limits.
- Chat moderation fails closed when the moderation service is unavailable.
- Keep `.env` out of version control and rotate credentials if exposure is suspected.

## Known limitations and next steps

- The demo simulator requires a persistent API process; it is not a stateless serverless job.
- WebSocket fan-out, simulator coordination and in-memory rate limits are single-process. Redis pub/sub, a shared rate limiter and simulator leader election are needed before horizontal scaling.
- Automated tests currently focus on prediction-domain unit tests; browser end-to-end tests and broader API integration coverage remain future work.
- The seeded `demo` match is demonstration data, not a licensed external live-score feed.
- An always-on API service is recommended for uninterrupted simulation and WebSocket delivery.

## License

ISC. See the repository license file for details.
