# Architecture

This is a deeper breakdown of AnimeVerse's services and how they talk to each other. For setup instructions, see the root [README.md](../README.md).

## System diagram

```
Browser (React SPA, Vite dev server on :5173 / vite preview or any static host)
  |
  |-- calls ------------------> Express API (:8000)
                                   |
                                   |-- Prisma ------> Postgres (users, preferences, watchlist,
                                   |                   reviews, quotes, titles, anime cache, swipes)
                                   |
                                   |-- Redis -------> rate limiting (avatar upload, swipes,
                                   |                   watchlist, reviews, /anilist)
                                   |                   + response cache (users/me, preferences/me,
                                   |                   quotes/random, titles/random)
                                   |
                                   |-- /anilist ----> AniList public API (Redis-cached, one
                                   |                   shared 25 requests/minute budget)
                                   |
                                   |-- avatar upload -> Supabase Storage (avatars bucket)
                                   |                     + publishes a message to RabbitMQ
                                   |
                                   |                   RabbitMQ (avatar-thumbnails queue,
                                   |                   dead-lettered to avatar-thumbnails.dlq
                                   |                   on failure)
                                   |                     |
                                   |                     v
                                   |                   consumer.ts worker
                                   |                     -- downloads original from Supabase
                                   |                     -- resizes to 128x128 via sharp
                                   |                     -- uploads thumbnail to Supabase Storage
                                   |                     -- writes avatarThumbnailUrl via Prisma
                                   |                     -- invalidates the cached users/me entry
```

Discover, Explore's Browse & Search and the profile page's random-anime feature reach AniList only through the backend's `/anilist` routes (see the AniList request flow below).

## Services

| Service | Tech | Runs where | Talks to |
|---|---|---|---|
| Frontend | React 19 + Vite + TypeScript | Browser (dev server or static build) | Express API |
| API | Express 5 + TypeScript | `anime-verse-backend`, Docker `api` service | Postgres (via Prisma), Redis, AniList (via `/anilist`), Supabase Storage, RabbitMQ |
| Consumer | Node/TypeScript worker (`consumer.ts`) | Docker `consumer` service | RabbitMQ, Supabase Storage, Postgres (via Prisma) |
| Database | Postgres | Docker `postgres` service (or a hosted Postgres instance) | — |
| Queue | RabbitMQ | Docker `rabbitmq` service (management plugin enabled, UI on `:15672`) | — |
| Cache / rate limiter | Redis | Docker `redis` service | — |
| File storage | Supabase Storage | Hosted (Supabase project) | — |

No application-level reverse proxy or API gateway sits between the frontend and the API: no routing, auth, or rate-limiting logic lives there, and the frontend calls the Express API over whatever origin `VITE_API_URL` resolves to. In production, Cloudflare's tunnel does terminate TLS and proxy `api.minkim26.tech` at the network edge (see [Deployment status](#deployment-status) below); there's just no request-handling layer in front of the API itself.

## Request flow: a typical authenticated request

1. Browser sends a request with `Authorization: Bearer <access token>` (fetched from Auth0 and attached by `src/services/api.ts`).
2. Express's `requireAuth` middleware (`lib/auth.ts`) verifies the token (RS256-via-JWKS against the Auth0 tenant in production; HS256 against a shared test secret in the test suite), then resolves Auth0's opaque `sub` claim to a local `User` row via the `auth0Id` column and attaches `req.user = { id: <userId> }`. A `sub` with no matching `auth0Id` — one that has never called `POST /users/sync` — 404s here instead of resolving.
3. The route handler validates the request body with a Zod schema (`lib/zod.ts`), then reads/writes via Prisma, scoped to `req.user.id`. There is no separate authorization layer — ownership is enforced by always filtering/writing on the authenticated user's own ID, never a client-supplied one.
4. Errors thrown by Zod or Prisma are caught by `server.ts`'s centralized error handler and translated to an HTTP status (`ZodError` → 400, Prisma `P2003` invalid foreign key → 400, Prisma `P2025` record not found → falls through to the 404 handler).

## Request flow: AniList-backed pages (Discover, Browse & Search, random anime)

The frontend calls the Express API's `/anilist` routes (`src/services/anilist.ts` to `api/anilist.ts`), which call AniList's GraphQL API through `lib/anilistServer.ts`. Every route requires a signed-in user. This means:

- Responses are cached in Redis: search for 10 minutes, the Discover deck for 1 hour, one anime's details for 24 hours. Concurrent identical misses share one AniList call.
- Every call to AniList, including the anime-cache verification worker's, takes a slot from one budget of 25 requests per minute (`lib/anilistBudget.ts`). All users share it, where before each browser had AniList's 30 per minute to itself.
- When the budget is empty, or AniList fails or returns a 429, the proxy serves an expired copy with `X-Cache: STALE` if it has one. Otherwise the client gets a 429 (with `Retry-After`) or a 502.
- If AniList is unreachable and nothing is cached, Browse & Search and random-anime fail while the rest of the app keeps working.

## Request flow: avatar upload (async)

See [avatar-upload-pipeline.md](avatar-upload-pipeline.md) for the full walkthrough — this is the one feature in the app with a genuinely async, multi-hop request lifecycle (HTTP response comes back before the thumbnail exists).

## Rate limiting and caching (Redis)

Both live in `lib/redis.ts`, `lib/cache.ts`, and `lib/rateLimit.ts`.

- **Rate limited** (`express-rate-limit` + `rate-limit-redis`, so limits are shared across all `api` instances rather than per-process, keyed by authenticated user ID): `POST /avatar` (20 requests / hour), `POST /swipes` (200 requests / hour), writes to `/watchlist` and `/reviews` (100 requests / hour each), and every `/anilist` route (300 requests / minute).
- **Cached, read-through, no invalidation needed**: `GET /quotes/random` and `GET /titles/random` cache the full seeded list for 1 hour — the random pick still happens per-request against the cached list. There's no write path for these tables at runtime, so there's nothing to invalidate.
- **Cached with explicit invalidation**: `GET /users/me` and `GET /preferences/me` (5 min TTL as a safety net). Every endpoint that mutates a field either response includes explicitly busts the corresponding key: `POST /avatar` invalidates the user cache; `PUT /preferences/me` invalidates the preferences cache. Notably, **`consumer.ts` also invalidates the user cache** after it writes `avatarThumbnailUrl` — that field is a different process than the one that populated the cache, so without this the frontend could see a stale cached response even after the thumbnail finishes generating.

## Data model

```
User ──1:1── Preference
  │
  ├──1:N── WatchlistItem   (unique on userId + animeId)
  │
  └──1:N── Review          (unique on userId + animeId)

Quote   (no user association — static seed content)
Title   (no user association — static seed content)
```

`Quote` and `Title` replace what used to be hardcoded arrays inside `animeQuoteService.py` and `animeTitleService.py` in the pre-rewrite architecture; they're now seeded once from `data/quotes.json` and `data/titles.json` via `prisma/seed.ts` and served from Postgres.

## Why Supabase is Storage-only

Primary data lives in Postgres via Prisma, not Supabase's hosted Postgres. Auth is handled by Auth0 (see above), not Supabase Auth. Supabase is used only for its managed object storage, for user-uploaded avatar images and generated thumbnails — the one place in the app where real binary file storage is actually needed.

## CI

`.github/workflows/ci.yml` runs three jobs on every push/PR to `main`: `frontend` (lint, build, Vitest), `backend` (type-check, migrate+seed, Vitest against real Postgres/Redis/RabbitMQ service containers), and `e2e` (starts the real Express API against the same kind of service containers, then runs the Playwright suite against a dedicated dev server on `:5174`). In `e2e`, the backend talks to a mock AniList (`anime-verse-backend/scripts/mock-anilist.ts`) instead of the real API. No job deploys anywhere — it's build/test verification only.

A fourth workflow, `.github/workflows/update-e2e-snapshots.yml`, is `workflow_dispatch`-only (manual trigger, never runs on push/PR). It regenerates the Linux Playwright visual-regression baselines and opens a PR with the diff — see `CLAUDE.md`'s "UI Change Workflow" section.

A fifth, `.github/workflows/anilist-smoke.yml`, runs nightly and on manual dispatch. It runs the backend's real AniList queries against the live API and fails when AniList changes its responses. It isn't a PR check.

## Deployment status

AnimeVerse runs in production: frontend on Cloudflare Workers, backend on a home-lab Proxmox host behind a Cloudflare Tunnel, Postgres on Supabase. See the root [README.md](../README.md#deployment) for the current setup and deploy pipeline — this doc stays focused on how the services talk to each other, not where they run.
