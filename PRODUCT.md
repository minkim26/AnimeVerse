# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Anime fans who want personalized recommendations without the effort of manually rating or curating lists. They land on the app, swipe (skip / like / love) through an AniList-backed deck, and expect their taste to show up in recommendations immediately, not after some onboarding survey.

Secondary audience: technical reviewers of this project as a craft/portfolio piece (recruiters, other engineers). Their "job" is judging the quality of the build itself, not discovering anime.

## Product Purpose

AnimeVerse turns swipe reactions into a personal anime taste profile and uses it to recommend new titles. Users sign up, swipe through an AniList-sourced deck, and get "For You" picks ranked by similarity to their taste vector, plus a genre/sort/search browser against AniList's full catalog. A profile page handles account management, avatar upload, and lightweight extras (random anime/quote/title generators).

Success is two things at once: real anime fans get recommendations that feel accurate off very little explicit input, and the build itself demonstrates production-grade engineering and design craft (this is a live, publicly deployed personal project, not a tutorial app).

## Positioning

The swipe mechanic itself is the differentiator versus AniList, MyAnimeList, and other trackers: those require manually building and maintaining lists or entering ratings before recommendations improve. AnimeVerse's taste vector updates from binary swipe reactions in real time, so recommendation quality is a byproduct of normal browsing, not a separate curation chore.

## Operating Context

- Live production app: frontend on Cloudflare Workers (https://animeverse.minkim26.tech), backend on a home-lab Proxmox LXC container reached through an outbound-only Cloudflare Tunnel, Postgres on Supabase. Built and run at hobby-project cost (no ongoing hosting budget) — this is an operating constraint, not just a deployment detail.
- Sign-in is Auth0's hosted Universal Login; there is no in-house auth.
- All anime data (Discover's deck, Explore's For You and Browse & Search, the profile page's random-anime widget) comes live from the AniList GraphQL API, fetched client-side. AniList is the sole source of anime content; nothing is fabricated or hand-curated.
- Avatar upload is asynchronous: the original uploads immediately, a background worker generates the thumbnail, and the UI shows a brief "generating" gap.

## Capabilities and Constraints

- Recommendations are computed fresh per request from a user's swipe history; there is no stored per-user taste profile beyond the swipes themselves, so a new swipe's effect on recommendations is immediate.
- No backend endpoint exists for browsing or proxying AniList data — Discover, Explore's Browse & Search, and the profile widget all call AniList directly from the browser, rate-limited to AniList's 30 req/min.
- Watchlist and Reviews are fully built on the backend (models, routes, ownership checks) but intentionally have no frontend UI yet — a deliberate scope decision, not a gap to silently fill.
- `Preference.genres` is currently display/edit-only and no longer feeds recommendations or Discover filtering (that's driven by swipes and the adult-content toggle) — planned for removal.

## Brand Commitments

None binding. The current name ("AnimeVerse"), favicon, and og-image are not locked in — the user has explicitly said they're open to a full visual refactor, including replacing the favicon. Treat the existing look as evidence of the incumbent system, not a constraint to preserve.

## Evidence on Hand

- Real, live AniList catalog data (titles, posters, synopses, tags) — no mocked or placeholder anime content.
- Real production deployment with real traffic exposure (public SEO assets: sitemap, robots.txt, og-image, llms.txt).
- No testimonials, case studies, press, or user-research findings exist. Future work must not fabricate any of these.

## Product Principles

1. Discovery should cost the user almost nothing — swipe, don't curate. Any new feature that reintroduces manual rating/list-building friction works against the core mechanic.
2. Recommendations reflect real, recent behavior. Prefer live computation from actual swipes over cached or stale profile state.
3. Real data only, end to end — AniList's live catalog for content, no fabricated testimonials, benchmarks, or placeholder users anywhere in the product.
4. Design and infrastructure choices should fit hobby-project scale and cost (home-lab hosting, no budget for paid infra) rather than assuming enterprise scale.
5. Execution quality is itself a success criterion — this app is also a portfolio piece, so craft and polish matter beyond minimum viable functionality.
