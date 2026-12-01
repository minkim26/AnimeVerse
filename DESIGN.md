---
name: AnimeVerse
description: A shelved video-rental aisle of real anime posters, browsed row by row like a Netflix shelf.
colors:
  paper: "oklch(95.5% 0.014 75)"
  surface: "oklch(99% 0.004 85)"
  ink: "oklch(18% 0.025 260)"
  muted: "oklch(42% 0.03 255)"
  line: "oklch(84% 0.014 255)"
  accent: "oklch(60% 0.20 35)"
  accent-hover: "oklch(54% 0.20 35)"
  secondary: "oklch(56% 0.15 230)"
  hero: "oklch(13% 0.02 260)"
typography:
  display:
    fontFamily: "Anton, 'Arial Narrow Bold', sans-serif"
    fontSize: "clamp(2.5rem, 1.6rem + 4vw, 4.5rem)"
    fontWeight: 400
    lineHeight: 0.95
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Inter Variable, Inter, system-ui, -apple-system, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 400
    lineHeight: 1.5
  label:
    fontFamily: "Courier Prime, 'Courier New', monospace"
    fontSize: "0.65rem"
    fontWeight: 700
    letterSpacing: "0.03em"
rounded:
  tile: "0.5rem"
  card: "0.375rem"
  pill: "0.25rem"
spacing:
  container-max: "72rem"
  section-y: "clamp(4rem, 3rem + 4vw, 6rem)"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.paper}"
    rounded: "{rounded.pill}"
    padding: "0.75rem 2rem"
  button-primary-hover:
    backgroundColor: "{colors.accent-hover}"
  button-outline:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    rounded: "{rounded.pill}"
    padding: "0.75rem 2rem"
---

# Design System: AnimeVerse

## Overview

**Creative North Star: "The VHS/LaserDisc Rental Wall"**

AnimeVerse's forward visual world reads as a shelved video-rental aisle, not a SaaS hero or a neon-cyberpunk anime-site cliché — both explicitly refused. Real AniList poster art fills laminated poster cards under a worn shop-fluorescent white ground with a faint grain overlay, so the surface reads as physical and lived-in rather than a clean digital fill. Condensed poster-bold display type carries hand-set video-store signage energy; a monospace "readout" face handles metadata. Depth is cast light (soft blurred shadows), never a flat hard-offset block shadow — this is not a neobrutalist system.

This is the app's **forward** direction: what new and rebuilt surfaces should adopt. Its tokens are scoped to `.theme-rental-wall` rather than `:root`, so Navbar and Footer re-theme automatically wherever they mount inside it. Two pages now render this world — Home (`src/pages/Home.tsx`) and Watchlist (`src/pages/Watchlist.tsx`, new this round) — while the rest of the app (Discover, Explore, Profile, Preferences, Login, Signup, PrivacyPolicy, NotFound) still renders the prior **Bento Editorial** system untouched — see "Incumbent system" below.

Home's current build is a vertical stack of labeled shelf rows — Trending Now, Top Rated, New Arrivals, and four single-genre rows (Action, Romance, Comedy, Slice of Life) — each independently querying AniList, auto-paginating further posters in as the visitor scrolls a row, and rendered as uniform-size cards rather than the mixed-size masonry wall this world shipped with earlier. Three `ShelfSign` plaques (ink-navy cards with short instructional copy, e.g. "Swipe your way through the shelf" linking to `/discover`) break up the stack instead of one hero banner. Clicking any poster opens `AnimeDetailModal` via a framer-motion shared-element (`layoutId`) transition — the poster visibly grows from its shelf position into a centered modal with score/episode/status/studio pills, genre chips, synopsis, a watchlist toggle, and a link out to the anime's real AniList page. Watchlist reuses the same row-of-cards-plus-modal pattern for the signed-in user's saved titles, each card carrying a small remove button.

This round replaced an earlier "Hero Shelf Photo + Detail Passages" composition wholesale — a full-bleed mixed-size masonry wall, four detail-passage sections reusing wall content, and a closing checkout/CTA panel with a radial glow. None of that survives in the shipped code: the user supplied a direct, prescriptive engineering spec for the shelf-row/modal/watchlist build described above and explicitly rejected the checkout panel, the detail passages, and mixed-size tiling ("NOT a cluttered mixed-size layout"). There is no concept-seed FORM/seed key for this round — the direction came from that spec plus clarifying-question answers, not a new visual-world workshop. Palette, type families, and radii are unchanged from the prior round; only composition and the site's feature set changed.

**Key Characteristics:**
- Real poster art supplies all color richness; the palette itself stays a near-neutral shop-white/ink-navy structure plus one hot accent.
- Poster cards are uniform in size within a row — a deliberate reversal of the earlier mixed-size wall, which read as cluttered.
- The shared-element modal morph (`layoutId` on the clicked poster image, shared between `AnimeCard` and `AnimeDetailModal`) is the page's one big motion moment: the poster visibly grows/moves from its shelf position into the modal.
- Each shelf row ends in a "ledge" — a hairline border plus a soft shadow reading as a shelf lip — rather than a literal wood-grain texture, keeping the laminate/fluorescent-light material language instead of reaching for a mismatched skeuomorphic material.
- Tags flatten from the app's old pill radius into a small rectangular shape (`{rounded.pill}`, 0.25rem) — still expressed on buttons; no dedicated tag/chip component ships in the current build (see Components).

## Colors

The palette itself is a near-neutral shop-white and ink-navy structure; color richness comes from the real poster art laid over it, not from the palette.

### Primary
- **Rental-Sticker Red** (`oklch(60% 0.20 35)`, `--color-accent`): CTA buttons (`.btn-accent`, used by the watchlist toggle and "View full details" affordances), focus rings, `::selection`, the scrollbar thumb, and the active nav underline.

### Secondary
- **Laminate Blue** (`oklch(56% 0.15 230)`, `--color-secondary`): defined in `.theme-rental-wall` and carried in the frontmatter as a live token, but has no current consumer on Home or Watchlist — its prior role (`.shelf-tag-alt`, an alternating category-tag color) shipped with the now-deleted tag component. Don't restate its old role as current; treat it as reserved, not evidenced.

### Neutral
- **Shop-Fluorescent White** (`oklch(95.5% 0.014 75)`, `--color-paper`): page ground, under the grain overlay (see Elevation & Depth).
- **Case Plastic** (`oklch(99% 0.004 85)`, `--color-surface`): card backgrounds (`.surface-card`, the modal panel), a shade lighter than the page ground.
- **Spine-Ink Navy** (`oklch(18% 0.025 260)`, `--color-ink`): primary text, `ShelfSign`'s plaque background, scrims behind the modal's close button and pill labels.
- **Faded Label Gray** (`oklch(42% 0.03 255)`, `--color-muted`): secondary/body copy, genre-chip text, inactive nav links.
- **Shelf-Edge Line** (`oklch(84% 0.014 255)`, `--color-line`): borders, the shelf-row ledge, dividers.
- **Backroom Black** (`oklch(13% 0.02 260)`, `--color-hero`): defined in `.theme-rental-wall` and carried in the frontmatter, but its documented role (a dark checkout-panel ground) shipped with the now-deleted checkout panel; `ShelfSign`'s dark plaque uses `--color-ink`, not `--color-hero`. No current consumer on Home or Watchlist — reserved, not evidenced.

### Named Rules
**The One Hot Color Rule.** `--color-accent` (rental-sticker red) is reserved for CTAs (`.btn-accent`), focus rings, `::selection`, the scrollbar thumb, and the active nav underline — never a body or ambient decorative fill. Its rarity is what makes a CTA read as urgent.

## Typography

**Display Font:** Anton (with 'Arial Narrow Bold', sans-serif fallback)
**Body Font:** Inter Variable (with Inter, system-ui, -apple-system, sans-serif fallback)
**Label/Mono Font:** Courier Prime (with 'Courier New', monospace fallback)

**Character:** A condensed, all-caps poster-bold display paired with a plain humanist body and a typewriter-mono label face — hand-set video-store signage over an otherwise quiet reading experience, with metadata stamped like a laminated price tag.

### Hierarchy
- **Display** (400, uppercase, `-0.01em` tracking): sized per placement rather than one hero clamp in this build — `Watchlist.tsx`'s page heading runs `text-3xl`, `AnimeDetailModal`'s title runs `text-2xl`, `ShelfSign`'s plaque heading runs `text-xl sm:text-2xl`, and each `ShelfRow`'s label runs `text-lg sm:text-xl`. The frontmatter's `clamp(2.5rem, 1.6rem + 4vw, 4.5rem)` remains a live `@theme` token but renders nowhere on Home or Watchlist currently — don't assert a 4.5rem hero moment in prose.
- **Body** (400, 1.125rem/`text-lg` token; observed prose in the modal runs `text-sm`): synopsis and description copy.
- **Label** (700, 0.65rem, `0.03em` tracking, uppercase, monospace): the modal's metadata pills (score/episode/status/studio) and genre chips.

### Named Rules
**The Signage, Not Body Rule.** Anton is reserved for large uppercase headline moments (row labels, plaque headings, page headings, the modal title). It never sets body copy or UI chrome — that stays on Inter.

## Layout

Home and Watchlist both stay inside the `max-w-6xl` (72rem) container with `px-4` gutters — there is no full-bleed section in the current build. Home is a vertical flex stack (`flex flex-col gap-2`) of `ShelfRow`s interleaved with `ShelfSign` plaques (`w-fit mx-auto my-10`). Each `ShelfRow` is a horizontally-scrolling flex row (`flex gap-3 overflow-x-auto`) of fixed-width cards (`w-[140px] sm:w-[160px]`), auto-paginating via an `IntersectionObserver` sentinel (`useInView`, reused from earlier work) at the row's end; the sentinel remounts with a fresh key each time the row grows so it re-arms instead of firing once. Watchlist uses a responsive CSS grid (`grid-cols-2 sm:grid-cols-3 md:grid-cols-4`) instead of horizontal rows, since a saved-items page has no natural row grouping.

### Named Rules
**The Uniform Shelf Rule.** Poster cards within a row (or the Watchlist grid) are all the same size. This is a deliberate reversal of an earlier mixed-size composition in this world, which the build replaced after it read as cluttered — don't reintroduce scale-as-importance sizing into a shelf row.

## Elevation & Depth

Depth reads as cast light, not a flat neobrutalist costume: shadows are real soft-blurred drop shadows (never a hard-offset, zero-blur block shadow), and the grain overlay is what pushes the flat page-white toward "worn physical surface" rather than "clean digital fill." A fixed, non-interactive SVG-noise `::before` layer sits over `.theme-rental-wall` at 9% opacity with `mix-blend-mode: multiply`.

Each `ShelfRow` closes in a "ledge": a 2px `--color-line` bottom border plus a soft inset-style shadow (`0 6px 10px -8px var(--color-ink)`) reading as a shelf lip under the row. This is deliberately not a literal wood-grain texture — it stays inside the cast-light/laminate material language rather than introducing a mismatched skeuomorphic material.

### Shadow Vocabulary
- **sm** (`0 1px 2px oklch(18% 0.025 260 / 0.14), 0 3px 8px oklch(18% 0.025 260 / 0.10)`): resting card shadow (`.surface-card`).
- **md** (`0 4px 10px oklch(18% 0.025 260 / 0.14), 0 10px 24px oklch(18% 0.025 260 / 0.12)`): dark-card / mobile menu elevation.
- **lg** (`0 8px 20px oklch(18% 0.025 260 / 0.16), 0 20px 44px oklch(18% 0.025 260 / 0.18)`): `ShelfSign`'s plaque shadow and the detail modal's panel shadow.

### Named Rules
**The Cast-Light Rule.** Shadows are always blurred, never hard-offset with zero blur — including the shelf-row ledge above. This world is explicitly not neobrutalist; don't reach for a flat block shadow here.

## Shapes

Corners are tight, not soft: tile radius `0.5rem`, card radius `0.375rem`. The pill radius flattens hard from the app's old `999px` down to `0.25rem`, expressed on `.btn-accent`/`.btn-outline`/`.pill`. `ShelfSign`'s plaque carries a small fixed rotation per instance (`-2deg`, `1.5deg`, `-1deg` on Home's three plaques) — this is the one place rotation survives in the current build. Poster cards themselves (`AnimeCard`, `ShelfRow` skeletons) carry no rotation and no `--tilt` variable; the earlier "every tile tilts" invariant does not hold for the shipped shelf.

## Components

### Buttons
- **Shape:** pill (`0.25rem` inside this scope — see Shapes).
- **Primary:** `--color-accent` background, `--color-paper` text, `0.75rem 2rem` padding (`px-8 py-3`), hover darkens to `--color-accent-hover`, `translateY(-1px)` lift on hover.
- **Outline:** transparent background, `--color-ink` text, `--color-line` border; hover fills `--color-surface`.

### Cards / Containers
- **Corner Style:** `0.5rem` (tile) or `0.375rem` (card).
- **Background:** `--color-surface` for light cards (`.surface-card`), `--color-ink` for `ShelfSign`'s dark plaque.
- **Shadow Strategy:** resting `shadow-sm`, elevated states `shadow-lg` (see Elevation & Depth).
- **Border:** 1px `--color-line` on `.surface-card`.

### Navigation
Sticky, blurred (`backdrop-blur`) translucent paper background, bottom border in `--color-line`. Active route gets a 2px `--color-accent` underline; inactive links are `--color-muted`, hovering to `--color-ink`. Mobile collapses to a hamburger-triggered dropdown panel sharing the same link treatment. The wordmark icon is Lucide's `Film`.

### Poster Card (`AnimeCard`)
The shared poster primitive used by both Home's shelf rows and Watchlist's grid (and, outside this world, Explore's Bento grids — it isn't Rental-Wall-exclusive). `.surface-card` background/border/shadow, `hover:-translate-y-1` lift (`--duration-normal`/`--ease-out-expo`) shared with its Bento Editorial usage. Inside `.theme-rental-wall`, `AnimeCard` and `ShelfRow` also accept an optional `onClick`/`layoutId` pair: when passed (as `ShelfRow` and `Watchlist` do), clicking the card's poster image fires the detail-modal flow instead of the card's own built-in tap-to-reveal-synopsis behavior that Explore still uses.

### Shelf Row (signature component)
A labeled, horizontally-scrolling row of uniform poster cards, each with its own AniList query (a sort, or a sort plus one genre) and its own auto-loading pagination (see Layout). Closes in the "ledge" described in Elevation & Depth. Seven ship on Home: Trending Now, Top Rated, New Arrivals, Action, Romance, Comedy, Slice of Life.

### Shelf Sign (signature component)
`ShelfSign` (`src/components/ShelfSign.tsx`) is a reusable ink-navy plaque — Anton headline, Courier Prime subline, a fixed per-instance rotation, optionally wrapped in a `Link`. Three appear on Home, each with short instructional copy pointing at a real action ("Swipe your way through the shelf" → `/discover`, "Keep What You Find" → `/watchlist`) rather than descriptive branding copy. This is the one component carried forward from the world's earlier signage card, generalized from a single overlay element into a standalone, repeatable plaque.

### Detail Modal (signature component)
`AnimeDetailModal` opens on a poster click via a framer-motion shared-element transition: the clicked poster's `motion.img` shares a `layoutId` (caller-scoped, e.g. `${rowLabel}-${anime.id}` or `watchlist-${animeId}`, since the same anime can be mounted in more than one row or grid at once) with the modal's own poster image, so the image visibly grows/moves from its shelf position into a centered panel rather than the modal simply appearing. The panel shows cover, title, metadata pills (score/episode-count/status/studio, `.pill`), genre chips, synopsis, a watchlist toggle (or a "Log in to save this" link when signed out), and a "View full details" link out to the anime's real AniList page. Escape and backdrop-click both close it.

### Named Rules
**The Morph, Not the Tilt Rule.** The shared-element `layoutId` morph between a shelf poster and the detail modal is this build's one authored motion moment. It replaces rotation as the world's signature device on posters — poster cards no longer tilt.

## Incumbent system (Bento Editorial, not yet migrated)

Every page outside Home and Watchlist (Discover, Explore, Profile, Preferences, Login, Signup, PrivacyPolicy, NotFound) still renders the prior, un-migrated token set defined at `:root` in `src/styles/tokens.css`, not the Rental Wall values above. This system is **not** carried in this file's frontmatter (which is Rental Wall-only, per the DESIGN.md token schema) — recorded here in prose only, for context when touching those pages:

- **Colors:** warm cream/oklch paper (`--color-paper: oklch(97.5% 0.012 85)`), oklch ink (`oklch(24% 0.03 55)`), a pastel bento-tile accent set (peach, mint, butter, sky, lilac) plus a single warm-red action accent (`oklch(55% 0.21 28)`).
- **Typography:** Fraunces Variable serif display, Inter Variable body; a `--text-hero` clamp (`clamp(3rem, 1.3rem + 7vw, 7rem)`) still lives in `@theme` and is used on `NotFound.tsx`.
- **Shapes:** soft/generous radii (`--radius-tile: 1.75rem`, `--radius-pill: 999px` — true pills, not the Rental Wall's flattened rectangle) and a 6-column `.bento-grid`.
- **Elevation:** the same warm-tinted soft-shadow vocabulary (`--shadow-sm/md/lg`), just built from the cream/ink palette instead of the shop-white/navy one.

Do not port Rental Wall's radius, color, or type values onto these pages as a drive-by change; migrate a page deliberately, one surface at a time, the way Home and Watchlist were.

## Do's and Don'ts

### Do:
- **Do** reserve `--color-accent` (rental-sticker red) for CTAs, focus rings, `::selection`, and active states (see The One Hot Color Rule) — never as an ambient decorative fill.
- **Do** use blurred, cast-light shadows (`--shadow-sm/md/lg`) for all elevation in this scope, including the shelf-row ledge (see The Cast-Light Rule).
- **Do** keep poster cards uniform in size within a row or grid (The Uniform Shelf Rule); don't reintroduce mixed-size, scale-as-importance tiling.
- **Do** scope the `layoutId` shared-element morph to the clicked card and route both Home and Watchlist through the same `AnimeDetailModal` (The Morph, Not the Tilt Rule).
- **Do** treat Rental Wall tokens as scoped to `.theme-rental-wall`; don't leak them onto pages still running Bento Editorial without a deliberate migration.

### Don't:
- **Don't** reach for a hard-offset, zero-blur block shadow — this world is explicitly not neobrutalist (see The Cast-Light Rule).
- **Don't** set body copy or UI chrome in Anton; it's reserved for large uppercase display moments.
- **Don't** give poster cards a per-tile rotation or `--tilt` variable — that device shipped with an earlier, now-replaced composition and does not describe the current shelf. Rotation is now scoped to `ShelfSign` plaques only.
- **Don't** treat the mobile horizontal-scroll shelf (`overflow-x-auto`, no edge fade/peek/scrollbar hint) as a finished pattern to copy elsewhere — it currently has no scroll affordance; that's a known gap, not a spec.
