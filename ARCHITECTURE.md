# Krikbuzz Live — Architecture

## 1. System overview

Krikbuzz Live is a mobile-first cricket match centre built from a static web client, a persistent Express API, a WebSocket hub, Supabase PostgreSQL, a demo ball simulator and Gemini-powered AI services.

```mermaid
flowchart TB
  Fan[Fan browser / installable PWA]
  Web[Static frontend<br/>Vercel]
  API[Express 5 API<br/>Node.js on Render]
  WS[WebSocket hub]
  DB[(Supabase PostgreSQL)]
  Sim[Persistent demo ball simulator]
  AI[Google Gemini API]

  Fan --> Web
  Web -->|HTTPS REST| API
  Fan <-->|WSS /ws| WS
  API --> DB
  WS --> DB
  Sim -->|persist delivery| DB
  Sim -->|broadcast delivery| WS
  Sim -.->|asynchronous commentary| AI
  API -->|chat moderation| AI
  API -->|question intent classification| AI
  API -->|calculate factual answer| DB
```

### Components

- **Frontend:** `web/` is a static, responsive Progressive Web App hosted on Vercel. It presents the match centre, scorecard, commentary, predictions, leaderboard, chat and Ask the Match interface.
- **API:** `apps/api/` is an Express 5 + TypeScript application. It owns authentication, authorization, request validation, data access and REST endpoints.
- **Realtime:** the WebSocket hub upgrades `/ws` connections, replays missed deliveries and broadcasts ordered delivery events to connected fans.
- **Database:** Prisma models persist users, matches, balls, predictions and chat messages in Supabase PostgreSQL.
- **Simulator:** a long-running process generates demo deliveries for the `demo` match and persists them before broadcasting.
- **AI:** Gemini supports short commentary, chat moderation and question-intent classification. It is not the source of truth for match statistics.

The API must run as a persistent Node.js service. The simulator, WebSocket hub and in-memory rate limits rely on process-level state and are not suitable for a stateless serverless-only deployment.

## 2. Data model

```mermaid
erDiagram
  USER ||--o{ PREDICTION : submits
  USER ||--o{ CHAT_MESSAGE : writes
  MATCH ||--o{ BALL : contains
  MATCH ||--o{ PREDICTION : receives
  MATCH ||--o{ CHAT_MESSAGE : hosts

  USER {
    string id PK
    string name
    string email UK
    string password_hash
    enum role
    datetime created_at
  }
  MATCH {
    string id PK
    string name
    enum status
    int current_innings
    datetime created_at
  }
  BALL {
    string id PK
    string match_id FK
    int innings
    int seq
    int over_number
    int ball_number
    string batsman
    string bowler
    int batter_runs
    int extra_runs
    string extras_type
    boolean is_wicket
    int total_runs
    string commentary
  }
  PREDICTION {
    string id PK
    string user_id FK
    string match_id FK
    int innings
    int over
    string bucket
    int points
  }
  CHAT_MESSAGE {
    string id PK
    string user_id FK
    string match_id FK
    string text
    datetime created_at
  }
```

### Constraints and indexes

- `users.email` is unique.
- `balls(match_id, seq)` is unique. The per-match sequence is also the replay cursor.
- `predictions(user_id, match_id, innings, over)` is unique, preventing a fan from submitting multiple predictions for the same over.
- Foreign keys maintain relationships between users, matches, deliveries, predictions and chat messages.
- Ball history is indexed by match, innings, over and ball number.
- Prediction and chat queries have match/user indexes.

## 3. Delivery lifecycle and reconnect

A browser tracks the last successfully received sequence number and can connect with `/ws?matchId=<id>&since=<seq>`.

```mermaid
sequenceDiagram
  participant Fan as Reconnecting fan
  participant Hub as WebSocket hub
  participant DB as PostgreSQL
  participant Sim as Simulator

  Fan->>Hub: Connect with last seq N
  Hub->>Hub: Register client for replay
  Hub->>DB: Read deliveries where seq > N
  DB-->>Hub: Ordered historical deliveries
  Hub-->>Fan: Replay N+1, N+2, ... in order
  Sim->>DB: Insert next delivery with seq M
  Sim->>Hub: Broadcast delivery M
  Hub->>Hub: Queue M while replay is active
  Hub->>Hub: Finish replay and flush queued events
  Hub-->>Fan: Continue live stream
```

The hub registers the client before replaying history. Deliveries arriving during replay are buffered by sequence and flushed after the historical query completes. Duplicate or already-delivered sequence numbers are ignored. If a consumer's send buffer grows beyond the configured threshold, it is disconnected and can reconnect from its last sequence to replay missed events.

## 4. Score calculation and prediction rules

- A delivery contributes `total_runs` to the innings.
- Only legal deliveries increment the over count; wides and no-balls do not.
- Run rate is calculated as `innings runs / legal balls × 6`.
- Batting, bowling, extras, boundaries and over summaries are derived from persisted delivery rows.
- Fans predict the run bucket for the next over: `0-5`, `6-10` or `11+`.
- Prediction scoring awards 10 points for an exact bucket, 3 for an adjacent bucket and 0 otherwise.
- Prediction scoring is applied after the over is completed.

## 5. AI boundaries

1. **Commentary:** the simulator commits and broadcasts a delivery first. Gemini is called asynchronously and receives delivery context. AI failure does not block delivery persistence or the live feed.
2. **Chat moderation:** the chat API checks submitted text with Gemini before persistence and broadcast. Moderation errors fail closed; blocked messages return HTTP 422 and unavailable moderation returns HTTP 503.
3. **Ask the Match:** Gemini returns an intent label only. The API queries persisted deliveries and calculates supported numerical answers in application code. Unsupported questions are not answered with invented match facts.
4. **Abuse controls:** authentication and Ask endpoints have per-IP limits; chat has a per-user limit. These counters are in-memory and therefore apply per API instance.

## 6. Authentication and authorization

- Passwords are hashed with bcrypt; plaintext passwords are never stored.
- JWTs are signed with the server-side `JWT_SECRET` and sent as Bearer tokens.
- Public signup always assigns the `fan` role. A request body cannot choose an admin role.
- The manual simulator endpoint requires a valid JWT with the `admin` role.
- Request payloads are validated with Zod.
- CORS is restricted to configured frontend origins.

To promote a trusted test account to admin, use the Supabase SQL editor after creating the account:

```sql
UPDATE public.users
SET role = 'admin'
WHERE email = 'trusted-admin@example.com';
```

Replace the example email with the trusted account's email. This operation must remain an administrator-controlled database action, not a public API route.

## 7. API surface

| Method | Path | Access |
|---|---|---|
| GET | `/api/health` | Public |
| GET | `/api/health/ready` | Public; checks database |
| POST | `/api/auth/signup` | Public; rate limited |
| POST | `/api/auth/login` | Public; rate limited |
| GET | `/api/auth/me` | Authenticated |
| GET | `/api/matches` | Public |
| GET | `/api/matches/:id/scorecard` | Public |
| GET | `/api/matches/:id/balls` | Public |
| POST | `/api/matches/:id/predictions` | Authenticated |
| GET | `/api/matches/:id/leaderboard` | Public |
| POST | `/api/matches/:id/chat` | Authenticated; moderated |
| GET | `/api/matches/:id/chat` | Public |
| POST | `/api/matches/:id/ask` | Public; rate limited |
| POST | `/api/matches/:id/simulate` | Admin only |
| WS | `/ws?matchId=<id>&since=<seq>` | WebSocket |

## 8. Deployment and configuration

- **Frontend:** Vercel static project serving the `web/` directory.
- **API:** Render Docker web service using `Dockerfile` and `render.yaml`. It must remain a persistent Node.js process for the simulator and WebSocket hub.
- **Database:** Supabase PostgreSQL.
- **Runtime configuration:** `DATABASE_URL` (runtime pooled connection), `DIRECT_URL` (direct migration connection), `JWT_SECRET`, `CORS_ORIGIN`, `GEMINI_API_KEY` and optional `GEMINI_MODEL`.
- **Frontend configuration:** the public API base URL is configured in `web/config.js`. Never put database credentials, JWT secrets or Gemini keys in frontend configuration.

The PWA caches the application shell and previously loaded match information. API responses are not treated as a general-purpose offline data store.

## 9. Trade-offs and scaling

### Current design

- A single persistent API process keeps the simulator and WebSocket hub simple for the demo/evaluation workload.
- PostgreSQL is the durable source of truth; WebSocket memory is not relied upon for replay.
- The demo simulator provides repeatable match activity without requiring a third-party live-score provider.
- Gemini is limited to commentary, moderation and question classification; match calculations remain deterministic application logic.

### Limitations

- The WebSocket hub and simulator currently run in one API process.
- In-memory rate-limit counters are not shared between instances.
- A sleeping/free API service can interrupt continuous simulation and WebSocket availability.
- Automated tests currently focus on prediction-domain unit logic; broader API integration and browser end-to-end coverage remain future work.
- The demo match is simulated data and must not be presented as an official live fixture feed.

### Scaling path

For a larger concurrent audience:

1. Run multiple API/WebSocket instances behind a load balancer.
2. Publish persisted delivery events through Redis Pub/Sub or a durable event stream so each hub can fan out locally.
3. Use a distributed simulator lease or leader election so only one simulator writes the next sequence for a match.
4. Move rate-limit counters to Redis so limits apply consistently across instances.
5. Partition fan-out by match, monitor connection counts and send-buffer sizes, and disconnect slow consumers so replay remains the recovery path.
6. Keep PostgreSQL as the durable source of truth and use an always-on service for continuous match delivery.

