---
version: 1
slug: "src-pages-home-tsx"
primary_target: "src/pages/Home.tsx"
related_targets: []
---

## Direction contract

THESIS: The whole page is one shelf, not a hero decorating a marketing page: one large, full-bleed establishing photograph of the shelf anchors the top, and scrolling doesn't introduce new dense content blocks — it zooms calmly into detail passages of that same shelf (a handful of posters up close with real rating/episode data, then the checkout counter). Refuses the auto-scrolling marquee and wall-to-wall masonry busyness this round's earlier rolls tried and the user rejected as gimmicky/overwhelming, and refuses the original shipped page's hero-plus-generic-sections pacing as not immersive enough.

OWN-WORLD: Same identity as shipped — worn shop-fluorescent white ground, deep spine-ink navy/black structure, real AniList poster art for color richness, condensed poster-bold display, monospace metadata readouts, laminated shelf-tag styling. Pushed bolder per this round's feedback: the hot rental-sticker red/orange now commits to larger fields (not just buttons/small tags), with one deliberate traveling warm-light passage marking the page's climactic moment rather than accent color spread evenly and thinly.

STORY: A first-time visitor lands inside a real, richly detailed shelf photograph and reads it as a place, not a pitch. Scrolling calmly reveals what's already there — a few titles up close with real rating/episode data, then the counter — instead of the page explaining itself with headline copy competing against the shelf. The sell is implicit: "Start Your Rental Card" arrives as the natural last beat of walking the aisle, not a banner shouting over the shelf throughout.

FIRST VIEWPORT: One large, full-bleed establishing shot of the shelf — dozens of real posters (30-60+), face-out and spine-out mixed, composed with real photographic depth (foreground/midground/background scale variation, not a flat grid) — fills the entire first viewport. No separate headline/subcopy column; the page's title is staged as signage genuinely mounted in the shelf scene, not floating UI text over it.

FORM: Composition (surface scope) roll — "Hero Shelf Photo + Detail Passages," candidate 3 of 7 on a second grounded list (round 2; round 1's seven candidates were eliminated after a re-roll following feedback that they read as gimmicky/overwhelming); seed key 011b55d7. Raised with: Busytown cross-section's evenly-scaled, calm hover-disclosure interaction (hovering a poster reveals its detail without adding page density); the Bollywood poster's scale-as-importance hierarchy (one real anchor image genuinely larger than the rest, not a uniform grid); the daylight-section's single traveling light passage (one deliberate warm-accent moment rather than accent scattered evenly thin).

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.

## Round 3 — superseded by a direct engineering spec, not a concept-seed roll

The round-2 contract above ("Hero Shelf Photo + Detail Passages") shipped, but the user then supplied a detailed, prescriptive engineering spec for a "bookshelf" browsing UI (Netflix-style shelf rows, a framer-motion shared-element detail modal, a real watchlist feature, moving nothing since /discover already was the swipe deck) and explicitly rejected the checkout CTA panel, the four detail-passage sections, and by extension the mixed-size masonry wall itself ("NOT a cluttered mixed-size layout"). This round replaced all of it: `Home.tsx` is now a vertical stack of uniform-card `ShelfRow`s (Trending Now, Top Rated, New Arrivals, four genre rows) with `ShelfSign` plaques between them (the one surviving element of round 2 — generalized from a single overlay card into a reusable instructional signpost), opened via `AnimeDetailModal`. A new `/watchlist` route (also themed `.theme-rental-wall`) was added, backed by the previously-unused backend watchlist API. `.shelf-sleeve`/`.shelf-tag`/`.shelf-tag-alt` (round 1-2's signature component and tag classes) are unused and removed from `tokens.css`. No new concept-seed round produced this — the direction came directly from the user's own spec plus clarifying-question answers (wall replaced entirely; "View full details" links out to AniList rather than a new internal page; no personalized row on Home; shelf rows auto-load on scroll), so there is no FORM/seed key for this round. Palette, type, and radii are unchanged from round 2.
