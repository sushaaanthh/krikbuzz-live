# Krikbuzz Live — Architecture

## System overview

Krikbuzz Live uses a static mobile-first web client, a long-running Express API, a WebSocket hub, Supabase PostgreSQL, a background ball simulator, and Gemini for bounded AI tasks.

```mermaid
flowchart LR
  Fan[Fan browser / PWA] -->|HTTPS REST| API[Express API]
  Fan <-->|WSS /ws| Hub[WebSocket hub]
  API --> DB[(Supabase PostgreSQL)]
  Sim[Demo ball simulator] -->|persist delivery| DB
  Sim -->|broadcast ball| Hub
  Sim -.->|async commentary| Gemini[Gemini API]
  Gemini --> Sim
  API -->|moderate chat| Gemini
  API -->|classify question intent| Gemini
  API -->|calculate factual answer| DB
  Hub --> Fans[Connected fans for match]
```

- **Frontend:** `web/` is a static PWA hosted on Vercel. It renders the scoreboard, commentary, scorecard, predictions, leaderboard, fan chat and Ask the Match.
- **API:** `apps/api/` is an Express 5 + TypeScript server. It owns authentication, authorization, validation, data access and REST endpoints.
- **Realtime:** `apps/api/src/realtime/websocket.ts` upgrades `/ws` connections and fans out ordered delivery events.
- **Database:** Prisma models persist users, matches, balls, predictions and chat messages in Supabase PostgreSQL.
- **Simulator:** one long-running process generates a delivery for the `demo` match at least every three seconds.
- **AI:** Gemini is used for short commentary, moderation and question-intent classification. It is not the source of truth for match statistics.

## Data model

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

### Important constraints and indexes

- `users.email` is unique.
- `balls(match_id, seq)` is unique: the per-match sequence is the replay cursor.
- `predictions(user_id, match_id, innings, over)` is unique: a fan cannot submit twice for the same over.
- Foreign keys cascade when a user or match is deleted.
- Ball history is indexed by match, innings, over and ball number.
- Prediction and chat queries have match/user indexes.

## Reconnect and replay sequence

A browser stores the last successfully received sequence number and connects with `/ws?matchId=demo&since=<seq>`.

```mermaid
sequenceDiagram
  participant Fan as Reconnecting fan
  participant Hub as WebSocket hub
  participant DB as PostgreSQL
  participant Sim as Simulator

  Fan->>Hub: Connect with last seq = N
  Hub->>Hub: Register client as replaying
  Hub->>DB: SELECT balls WHERE seq > N ORDER BY seq
  DB-->>Hub: Ordered historical deliveries
  Hub-->>Fan: Replay N+1, N+2, ... in order
  Sim->>DB: Insert next ball with seq = M
  Sim->>Hub: Broadcast ball M
  Hub->>Hub: Queue M while replay is active
  Hub->>Hub: Finish replay, flush queued balls in order
  Hub-->>Fan: Continue live stream
```

The hub registers the client before replaying. Balls arriving during replay are buffered by sequence, then flushed after the historical query completes. Duplicate or already-delivered sequence numbers are ignored. If a consumer's WebSocket send buffer grows beyond the configured threshold, it is disconnected and can reconnect with its last sequence to replay missed balls.

## Score calculation

- A delivery contributes `total_runs` to the innings.
- Only legal deliveries increment the over count; wides and no-balls do not.
- Run rate is `innings runs / legal balls × 6`.
- Batting, bowling, extras, boundaries and over summaries are derived from persisted ball rows.
- Prediction scoring runs after six legal balls in an over: 10 points for an exact bucket, 3 for an adjacent bucket, otherwise 0.

## AI boundaries

1. **Commentary:** the simulator commits and broadcasts a ball first. Gemini runs asynchronously and can only see that delivery's fields; failure does not block the live feed.
2. **Moderation:** the chat API checks the message with Gemini before persistence and broadcast. Moderation errors fail closed; blocked messages return HTTP 422.
3. **Ask the Match:** Gemini returns an intent label only. The API then queries persisted deliveries and calculates the answer deterministically. Unsupported questions are refused rather than guessed.
4. **Cost/abuse controls:** auth and Ask endpoints have per-IP limits; chat has a per-user limit. These in-memory limits are per API instance.

## Authentication and authorization

- Passwords are hashed with bcrypt; plaintext passwords are never stored.
- JWTs are signed with `JWT_SECRET` and sent as Bearer tokens.
- Public signup always assigns `fan`; the request body cannot choose an admin role.
- The simulator endpoint requires a valid JWT with the `admin` role.

To promote a trusted test account to admin, use the Supabase SQL editor after the account has been created:

```sql
UPDATE public.users
SET role = 'admin'
WHERE email = 'trusted-admin@example.com';
```

Do not expose this operation as a public API route.

## Deployment and configuration

- **Frontend:** Vercel static project rooted at `web/`.
- **API:** Render Docker web service using `Dockerfile` and `render.yaml`. It must be a persistent Node process because the simulator and WebSocket hub are long-running.
- **Database:** Supabase PostgreSQL in `ap-northeast-1`.
- **Runtime environment:** `DATABASE_URL` (pooled runtime connection), `DIRECT_URL` (direct migration connection), `JWT_SECRET`, `CORS_ORIGIN`, `GEMINI_API_KEY`, and optional `GEMINI_MODEL`.

The PWA caches the application shell and the last scorecard/delivery history in browser storage. API responses are not cached by the service worker.

## Trade-offs and scaling to 100,000 fans

- The current WebSocket hub and simulator run in one API process. This is simple and reliable for the single-instance evaluation target, but not a multi-instance fan-out architecture.
- At larger scale, run multiple API/WebSocket instances and publish each persisted ball through Redis Pub/Sub or a durable stream. Every hub subscribes to the match channel and fans out locally.
- Use a distributed simulator lease/leader election so only one simulator writes each match's next sequence.
- Move rate-limit counters to Redis so limits apply consistently across instances.
- Partition or shard fan-out by match, monitor connection counts and send-buffer sizes, and disconnect slow consumers so replay remains the recovery path.
- Keep PostgreSQL as the durable source of truth; do not rely on WebSocket memory for replay.
- Use an always-on API plan for uninterrupted simulation. Render's free service may sleep when idle, so it is not suitable for the final always-live requirement.
