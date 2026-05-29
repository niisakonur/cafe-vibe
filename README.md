# Cafe Vibe

**QR-based real-time collaborative music queue for cafes.**
Customers scan a table QR, suggest songs from Spotify, and upvote what plays next — live, in their phone's browser, no app install.

> Portfolio project demonstrating: real-time systems (Socket.io rooms), Redis sorted sets for concurrent vote scoring, Spotify OAuth 2.0 with auto-refresh, PostgreSQL + Prisma, and a mobile-first Next.js PWA.

---

## Screenshots

<p align="center">
  <img src="docs/screenshots/5-side-by-side.png" alt="Owner dashboard and customer queue side by side" width="900"/>
  <br/>
  <sub><em>Owner dashboard (left) and customer queue (right) — same cafe, real-time synced via Socket.io. "2 live" is the customer-side presence counter; the mor-renkli <code>▲</code> on "Gitti Gideli" is this session's approval, persisted in Redis.</em></sub>
</p>

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/1-landing.png" alt="Landing page"/>
      <p align="center"><sub><strong>Landing</strong> — what the product is, in 30 seconds</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/2-owner-dashboard.png" alt="Owner dashboard with Spotify Connect, QR code and customer URL"/>
      <p align="center"><sub><strong>Owner dashboard</strong> — Spotify OAuth status, regenerable QR, customer URL, queue control</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/screenshots/3-customer-queue.png" alt="Customer queue tab with Now Playing card and approval voting"/>
      <p align="center"><sub><strong>Customer · Queue</strong> — live <em>Now Playing</em> card pulled from Spotify, queue sorted by approvals, taps toggle this session's ▲</sub></p>
    </td>
    <td width="50%" valign="top">
      <img src="docs/screenshots/4-customer-search.png" alt="Spotify search results for Tarkan"/>
      <p align="center"><sub><strong>Customer · Search</strong> — real Spotify catalog via the cafe's OAuth token (no per-customer Spotify account)</sub></p>
    </td>
  </tr>
</table>

---

## Architecture

```
┌────────────────────────────┐       ┌────────────────────────────────────┐
│  Customer Phone (PWA)      │       │  Cafe Owner Browser                │
│  scans QR → /c/{slug}      │       │  /owner/dashboard                  │
│  Next.js + Socket.io client│       │  Next.js + REST                    │
└──────────┬─────────────────┘       └──────────────┬─────────────────────┘
           │ WebSocket + REST                       │ REST + OAuth redirect
           ▼                                        ▼
┌──────────────────────────────────────────────────────────────────────────┐
│                    Node.js / Express + Socket.io                         │
│  · /api/auth, /api/owner/...   (JWT)                                     │
│  · /api/cafes/:slug/...        (customer endpoints)                      │
│  · /api/spotify/authorize, /api/spotify/callback  (OAuth 2.0)            │
│  · Background queue feeder → POST /me/player/queue every N seconds       │
└────┬─────────────────────────────────┬───────────────────────────────────┘
     │                                 │
     ▼                                 ▼
┌──────────────────┐         ┌──────────────────────────────────────────┐
│ PostgreSQL       │         │ Redis                                    │
│ (Prisma)         │         │  cafe:{slug}:queue   (ZSET, score=votes) │
│  CafeOwner       │         │  cafe:{slug}:track:{uri}   (HASH meta)   │
│  Cafe            │         │  cafe:{slug}:track:{uri}:voters  (HASH)  │
│  HistoryLog      │         │  cafe:{slug}:sessions   (ZSET by ts)     │
└──────────────────┘         │  cafe:{slug}:nowplaying  (string JSON)   │
                             └──────────────────────────────────────────┘
```

### Why this split?

* **Redis** holds everything *hot and ephemeral*: live vote tallies, session presence, the current queue. A vote is a single `ZINCRBY` — O(log N) and concurrency-safe — instead of a PostgreSQL UPDATE in a transaction.
* **PostgreSQL** holds everything *durable*: cafe/owner identity, Spotify tokens, the play-history log used for analytics ("Friday evenings tend to be Rock").
* **Socket.io rooms** (one per cafe, `cafe:{slug}`) let us broadcast `queue:updated` and `now_playing` to exactly the right phones without any topic routing.
* **The queue feeder worker** is the bridge: every `QUEUE_FEEDER_INTERVAL_MS`, for each cafe with Spotify connected, it checks `GET /me/player/currently-playing`. When the current track is near its end (or nothing is playing), it pops the top of *our* queue and pushes it to Spotify's queue via `POST /me/player/queue`. Vote storms hit Redis, not Spotify — we never get rate-limited.
* **One Spotify account per cafe** (owner connects via OAuth once). Customers never sign in; they just need a phone and the QR.

### Tech stack

| Layer | Tech |
| --- | --- |
| Customer UI | Next.js 14 (App Router), React 18, PWA manifest, Socket.io client |
| Owner UI | Next.js 14 (same app, `/owner/*` routes) |
| Backend | Node.js 20, Express, Socket.io, Zod validation, JWT auth, bcrypt |
| Music | Spotify Web API (search, currently-playing, queue), OAuth 2.0 |
| Hot state | Redis 7 (ioredis) — sorted sets + hashes |
| Durable state | PostgreSQL 16 + Prisma 5 |
| Infra | Docker Compose (Postgres + Redis on non-default ports to avoid clashes) |

---

## Getting it running locally

### Prerequisites

* **Node.js ≥ 20** (`node --version`)
* **Docker Desktop** running (for Postgres + Redis)
* **A Spotify Premium account** for the "cafe" (free Spotify accounts can't use the queue endpoint)
* **A Spotify Developer app** — see below

### 1. Create a Spotify Developer app

1. Go to <https://developer.spotify.com/dashboard> and sign in.
2. Click **Create app**.
3. Fill in any name/description. For **Redirect URI**, add exactly:
   ```
   http://localhost:4000/api/spotify/callback
   ```
4. Once created, open the app → **Settings**. Copy the **Client ID** and **Client Secret**.

### 2. Configure env files

```bash
cp apps/backend/.env.example apps/backend/.env
cp apps/web/.env.example apps/web/.env
```

Then edit `apps/backend/.env` and fill in:

* `SPOTIFY_CLIENT_ID` — from step 1
* `SPOTIFY_CLIENT_SECRET` — from step 1
* `JWT_SECRET` — generate one:
  ```bash
  node -e "console.log(require('crypto').randomBytes(64).toString('hex'))"
  ```

### 3. Install + boot

```bash
npm install                # installs both workspaces

npm run db:up              # docker compose up postgres + redis
npm run db:migrate         # creates the Prisma schema in Postgres

npm run dev:backend        # in one terminal — http://localhost:4000
npm run dev:web            # in another terminal — http://localhost:3000
```

#### Alternative: no Docker, just brew (macOS)

If you don't want Docker, the stack runs equally well on native services:

```bash
brew install postgresql@16 redis        # if not already installed
brew services start postgresql@16
brew services start redis

# Create role + db (one-time)
psql -d postgres -c "CREATE ROLE cafevibe WITH LOGIN PASSWORD 'cafevibe_dev' CREATEDB;"
psql -d postgres -c "CREATE DATABASE cafevibe OWNER cafevibe;"

# Point backend at native ports instead of the docker ones
sed -i '' 's|localhost:5433|localhost:5432|' apps/backend/.env
sed -i '' 's|localhost:6380|localhost:6379|' apps/backend/.env

npm run db:migrate
npm run dev:backend
npm run dev:web
```

> CREATEDB on the role is required by `prisma migrate dev` (it needs to create a temporary "shadow" database to verify migrations).

### 4. Try it out

1. Open **http://localhost:3000** → "I run a cafe — get started" → register.
2. Add a cafe (e.g. "Çankaya Coffee").
3. Click **Connect Spotify** → log in with your Spotify Premium account → grant.
4. On the **same Spotify account**, open the Spotify app (desktop/phone/web) and start playing *any* track — this gives the API an active device to queue onto.
5. Back on the dashboard, copy the **Customer URL** or scan the **QR**. Open it on your phone (same Wi-Fi works; for true phone testing use `ngrok http 3000`).
6. Search a song → tap it → watch it appear in the queue on both devices instantly. Vote on it. Within ~20 seconds of the current track ending, it'll be pushed to your Spotify queue.

> **Tip — testing without two devices:** open the customer URL in another browser tab / incognito window; each tab gets a separate `sessionId` so they count as separate "voters."

---

## Useful npm scripts

From the repo root:

| Script | What it does |
| --- | --- |
| `npm run db:up` | Start Postgres + Redis containers |
| `npm run db:down` | Stop them |
| `npm run db:logs` | Tail container logs |
| `npm run db:migrate` | `prisma migrate dev` against the backend schema |
| `npm run db:studio` | Open Prisma Studio at <http://localhost:5555> |
| `npm run dev:backend` | Nodemon-watching Node.js API on :4000 |
| `npm run dev:web` | Next.js dev server on :3000 |
| `npm run build` | Build both apps for production |

---

## REST API surface

All under `/api`. Customer endpoints are rate-limited (60 req/min/IP).

### Owner (Bearer JWT required)
| Method | Path | Purpose |
| --- | --- | --- |
| POST | `/auth/register` | `{ email, password, displayName? }` → `{ owner, token }` |
| POST | `/auth/login` | `{ email, password }` → `{ owner, token }` |
| GET | `/owner/cafes` | List my cafes |
| POST | `/owner/cafes` | Create a cafe `{ name, description? }` |
| GET | `/owner/cafes/:id` | Full detail incl. QR data URL |
| GET | `/owner/cafes/:id/analytics` | 14-day top tracks / artists / by-hour |
| POST | `/owner/cafes/:id/queue/clear` | Nuke the live queue |
| GET | `/spotify/authorize?cafeId=…` | Returns Spotify OAuth URL |
| GET | `/spotify/callback` | Spotify redirects here; persists tokens; bounces back to dashboard |

### Customer (public; rate-limited)
| Method | Path | Purpose |
| --- | --- | --- |
| GET | `/cafes/:slug` | Public cafe info |
| POST | `/cafes/:slug/session` | Mint a `sessionId` for an anonymous customer |
| GET | `/cafes/:slug/search?q=…` | Spotify search via the cafe's token |
| GET | `/cafes/:slug/queue?sessionId=…` | Current queue + now-playing + active user count |
| POST | `/cafes/:slug/queue` | `{ sessionId, track }` add a track |
| POST | `/cafes/:slug/vote` | `{ sessionId, trackUri, direction: 1 \| -1 }` |

## Socket.io events

Client connects to `NEXT_PUBLIC_WS_URL` and joins `cafe:{slug}`.

**Client → Server**
* `join_cafe({ cafeSlug, sessionId })` → ack with `{ queue, nowPlaying, activeUsers }`
* `vote({ trackUri, direction })`
* `heartbeat()`

**Server → Client (broadcast to room)**
* `queue:updated({ queue })`
* `now_playing({ nowPlaying })`
* `active_users({ count })`

---

## Production-readiness notes (intentionally out of scope)

This repo is an MVP for portfolio / interview demo, not a hardened SaaS. Things to harden before shipping:

* **Physical-presence enforcement** — the MVP relies on LAN reach: the customer URL lives at the cafe's host IP, so only people on the cafe Wi-Fi can scan and vote. Once deployed to a public domain, anyone on the internet could vote on a cafe they've never been to. The cleanest production fix is a **rotating QR code** displayed on a digital screen at the cafe: every ~5 minutes the owner-side dashboard mints a fresh short-lived nonce embedded in the QR; old screenshots of the QR stop working. This sidesteps captive-portal integration *and* avoids asking for the customer's geolocation. Other options considered: captive portal token injection (most robust, requires router config), browser geolocation API (privacy-invasive, easy to spoof), Wi-Fi SSID checks (impossible from a browser).
* **Per-cafe locking in the queue feeder** — currently one Node process; for HA you'd want BullMQ or a Redis-based mutex per cafe so two workers don't push the same track twice.
* **Refresh-token rotation** — Spotify *may* return a new `refresh_token`; we persist it when it does, but you'd want monitoring/alerts for cafes whose token went bad.
* **Vote abuse** — anyone with a `sessionId` can vote; one customer with many tabs is many sessions. For production, fingerprint + cap per device.
* **Encryption at rest for Spotify tokens** — currently plaintext columns; use envelope encryption (KMS) in production.
* **CSRF** for the OAuth `state` — currently a JWT, which is fine for this MVP; tighten to per-request nonce + cookie if you ever embed this in a third-party site.
* **Observability** — wire OpenTelemetry; the feeder is the most interesting thing to trace.

---

## Repo layout

```
cafe-vibe/
├── docker-compose.yml
├── package.json                # workspaces: apps/*
├── apps/
│   ├── backend/                # Node + Express + Socket.io
│   │   ├── prisma/schema.prisma
│   │   └── src/
│   │       ├── index.js        # bootstraps HTTP + WS + queue feeder
│   │       ├── config/env.js
│   │       ├── db/             # prisma + redis clients
│   │       ├── routes/         # /api router
│   │       ├── controllers/    # auth, cafe, queue, spotify, analytics
│   │       ├── services/       # spotifyService, queueService, queueFeeder, authService
│   │       ├── sockets/        # Socket.io setup, room model
│   │       ├── middleware/     # auth, errorHandler
│   │       └── utils/          # slugify
│   └── web/                    # Next.js 14 (customer PWA + owner dashboard)
│       ├── app/
│       │   ├── page.tsx                  # landing
│       │   ├── c/[slug]/page.tsx         # CUSTOMER PWA (queue, voting, search)
│       │   └── owner/
│       │       ├── login/page.tsx
│       │       ├── register/page.tsx
│       │       └── dashboard/page.tsx    # cafe + Spotify + QR + analytics
│       ├── lib/                # api client, socket client, session helpers
│       ├── public/             # manifest.json, icon.svg
│       └── styles/globals.css
```
