import { Router, type Response } from 'express'

import { requireAuth } from '../lib/auth.ts'
import { cachedUpstream } from '../lib/anilistCache.ts'
import { anilistLimiter } from '../lib/rateLimit.ts'
import { ANILIST_MAX_PAGE, AniListDeckQuery, AniListMediaParams, AniListSearchQuery } from '../lib/zod.ts'
import {
    AniListNotFoundError,
    AniListRateLimitError,
    AniListUpstreamError,
    fetchMediaDetail,
    fetchMediaPage,
    type MediaListVariables
} from '../lib/anilistServer.ts'

const router = Router()

// Per-user limit first, so one account can't spend the shared AniList budget on its own.
router.use(requireAuth, anilistLimiter)

const SEARCH_PER_PAGE = 24
const DECK_PER_PAGE = 50

const HOUR = 60 * 60
const DAY = 24 * HOUR

// freshSeconds: how long before a refresh is attempted. keepSeconds: how long the
// entry survives as a stale fallback. Deck pages are a fixed set (20 pages x 2
// adult settings), so they can be kept a week; search text and media ids are
// free-form, so their fallbacks are short to bound Redis memory.
const SEARCH_TIMES = { freshSeconds: 10 * 60, keepSeconds: HOUR }
const DECK_TIMES = { freshSeconds: HOUR, keepSeconds: 7 * DAY }
const MEDIA_TIMES = { freshSeconds: DAY, keepSeconds: 2 * DAY }

// Same labels the frontend's BROWSE_SORTS maps to; Shuffle is handled separately.
const SORT_TO_ANILIST = {
    Popularity: 'POPULARITY_DESC',
    'Highest Rated': 'SCORE_DESC',
    Newest: 'START_DATE_DESC'
} as const

/*
 * AniList marks explicit titles isAdult: true, but "Ecchi" (fanservice,
 * non-explicit) is a separate genre it doesn't cover, so both filters are
 * needed to fully hide adult content. Kept in sync by hand with
 * adultContentFilter in the frontend's src/services/anilist.ts.
 */
function adultContentFilter(showAdultContent: boolean): Pick<MediaListVariables, 'isAdult' | 'genre_not_in'> {
    if (showAdultContent) return {}
    return { isAdult: false, genre_not_in: ['Ecchi'] }
}

// A random page out of the 20 most popular (about 1000 titles at 50 per page).
function randomPage(): number {
    return Math.floor(Math.random() * 20) + 1
}

/*
 * The key is the operation plus its normalized params, built field-by-field
 * in a fixed order, so equivalent requests (e.g. the same genres in a
 * different order) share one entry. Params are validated by the Zod
 * allowlist, but search text and media ids are still free-form, so the key
 * space is bounded only by the upstream budget (see the keepSeconds notes
 * above), not by the schema.
 *
 * v2: entries are stored as { value, freshUntil } (see lib/anilistCache.ts),
 * a different shape from the bare values the first version wrote. Bump this
 * if that shape changes again, so old entries are ignored instead of misread.
 */
function cacheKey(operation: string, params: object): string {
    return `cache:anilist:v2:${operation}:${JSON.stringify(params)}`
}

/*
 * Maps AniList failures to HTTP responses; anything else (a Redis failure,
 * a bug) is rethrown for app.ts's 500 handler. By the time an error gets
 * here, lib/anilistCache.ts has already tried to serve an expired copy.
 */
async function respondWithUpstreamErrors(res: Response, run: () => Promise<void>): Promise<void> {
    try {
        await run()
    } catch (err) {
        if (err instanceof AniListNotFoundError) {
            res.status(404).send({ error: 'Anime not found' })
        } else if (err instanceof AniListRateLimitError) {
            if (err.retryAfter) res.set('Retry-After', err.retryAfter)
            res.status(429).send({ error: 'AniList rate limit reached. Try again shortly.' })
        } else if (err instanceof AniListUpstreamError) {
            console.error('AniList proxy error:', err.message)
            res.status(502).send({ error: 'AniList is unavailable. Try again shortly.' })
        } else {
            throw err
        }
    }
}

// One cached, randomly chosen page of the popularity-sorted pool; shared by /deck and /random.
function fetchRandomDeckPage(showAdultContent: boolean) {
    const page = randomPage()
    return cachedUpstream(cacheKey('deck', { page, adult: showAdultContent }), DECK_TIMES, () =>
        fetchMediaPage({
            page,
            perPage: DECK_PER_PAGE,
            sort: ['POPULARITY_DESC'],
            ...adultContentFilter(showAdultContent)
        })
    )
}

/**
 * @openapi
 * /anilist/search:
 *   get:
 *     tags: [AniList]
 *     summary: Browse and search anime through the AniList cache
 *     description: Cached in Redis for 10 minutes. Not an open GraphQL passthrough; only the parameters below are accepted. Sort `Shuffle` samples a random page of popular titles instead of paginating.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: genres, schema: { type: string }, description: 'Comma-separated genre names, e.g. Action,Comedy' }
 *       - { in: query, name: sort, schema: { type: string, enum: [Popularity, Highest Rated, Newest, Shuffle], default: Popularity } }
 *       - { in: query, name: page, schema: { type: integer, minimum: 1, maximum: 50, default: 1 } }
 *       - { in: query, name: q, schema: { type: string, maxLength: 100 }, description: Search text }
 *       - { in: query, name: showAdultContent, schema: { type: string, enum: ['true', 'false'], default: 'false' } }
 *     responses:
 *       200:
 *         description: OK
 *         headers:
 *           X-Cache:
 *             description: HIT (fresh cache), MISS (fetched from AniList), or STALE (an expired copy, served because AniList failed or the shared request budget is spent)
 *             schema: { type: string, enum: [HIT, MISS, STALE] }
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 anime: { type: array, items: { type: object } }
 *                 hasNextPage: { type: boolean }
 *       400:
 *         description: Invalid query parameter
 *       401:
 *         description: Missing or invalid token
 *       429:
 *         description: AniList rate limit reached, or this API's shared AniList request budget is spent, and no expired copy exists. Retry-After is in seconds.
 *       502:
 *         description: AniList failed or returned an error
 */
router.get('/search', async (req, res) => {
    const query = AniListSearchQuery.parse(req.query)
    const page = query.sort === 'Shuffle' ? randomPage() : query.page
    const sort = query.sort === 'Shuffle' ? 'POPULARITY_DESC' : SORT_TO_ANILIST[query.sort]
    // Sorted so click order maps to one cache key; genre_in is an unordered set filter to AniList.
    const genres = [...new Set(query.genres)].sort()

    const variables: MediaListVariables = {
        page,
        perPage: SEARCH_PER_PAGE,
        sort: [sort],
        ...(genres.length > 0 ? { genre_in: genres } : {}),
        ...(query.q ? { search: query.q } : {}),
        ...adultContentFilter(query.showAdultContent)
    }

    await respondWithUpstreamErrors(res, async () => {
        const { value, status } = await cachedUpstream(
            cacheKey('search', { page, sort: variables.sort, genres, q: query.q, adult: query.showAdultContent }),
            SEARCH_TIMES,
            () => fetchMediaPage(variables)
        )
        // Past the page cap the next request would be a 400, so don't offer one.
        res.set('X-Cache', status).status(200).send({
            anime: value.media,
            hasNextPage: value.hasNextPage && page < ANILIST_MAX_PAGE
        })
    })
})

/**
 * @openapi
 * /anilist/deck:
 *   get:
 *     tags: [AniList]
 *     summary: A pool of popular anime for the Discover swipe deck
 *     description: One cached page (50 titles) picked at random from the 20 most popular pages. Cached for 1 hour.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: showAdultContent, schema: { type: string, enum: ['true', 'false'], default: 'false' } }
 *     responses:
 *       200:
 *         description: OK
 *         headers:
 *           X-Cache:
 *             description: HIT (fresh cache), MISS (fetched from AniList), or STALE (an expired copy, served because AniList failed or the shared request budget is spent)
 *             schema: { type: string, enum: [HIT, MISS, STALE] }
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 anime: { type: array, items: { type: object } }
 *       400:
 *         description: Invalid query parameter
 *       401:
 *         description: Missing or invalid token
 *       429:
 *         description: AniList rate limit reached, or this API's shared AniList request budget is spent, and no expired copy exists. Retry-After is in seconds.
 *       502:
 *         description: AniList failed or returned an error
 */
router.get('/deck', async (req, res) => {
    const { showAdultContent } = AniListDeckQuery.parse(req.query)

    await respondWithUpstreamErrors(res, async () => {
        const { value, status } = await fetchRandomDeckPage(showAdultContent)
        res.set('X-Cache', status).status(200).send({ anime: value.media })
    })
})

/**
 * @openapi
 * /anilist/random:
 *   get:
 *     tags: [AniList]
 *     summary: One random popular anime
 *     description: Picked from the same cached pages as /anilist/deck.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: query, name: showAdultContent, schema: { type: string, enum: ['true', 'false'], default: 'false' } }
 *     responses:
 *       200:
 *         description: OK
 *         headers:
 *           X-Cache:
 *             description: HIT (fresh cache), MISS (fetched from AniList), or STALE (an expired copy, served because AniList failed or the shared request budget is spent)
 *             schema: { type: string, enum: [HIT, MISS, STALE] }
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 anime: { type: object }
 *       400:
 *         description: Invalid query parameter
 *       401:
 *         description: Missing or invalid token
 *       404:
 *         description: The sampled page was empty
 *       429:
 *         description: AniList rate limit reached, or this API's shared AniList request budget is spent, and no expired copy exists. Retry-After is in seconds.
 *       502:
 *         description: AniList failed or returned an error
 */
router.get('/random', async (req, res) => {
    const { showAdultContent } = AniListDeckQuery.parse(req.query)

    await respondWithUpstreamErrors(res, async () => {
        const { value, status } = await fetchRandomDeckPage(showAdultContent)
        const anime = value.media[Math.floor(Math.random() * value.media.length)]
        if (!anime) {
            res.status(404).send({ error: 'Anime not found' })
            return
        }
        res.set('X-Cache', status).status(200).send({ anime })
    })
})

/**
 * @openapi
 * /anilist/media/{id}:
 *   get:
 *     tags: [AniList]
 *     summary: Full details for one anime
 *     description: Includes score, episodes, status, season, studio, and trailer. Cached for 24 hours; a missing anime is not cached.
 *     security: [{ bearerAuth: [] }]
 *     parameters:
 *       - { in: path, name: id, required: true, schema: { type: integer, minimum: 1 }, description: AniList media id }
 *     responses:
 *       200:
 *         description: OK
 *         headers:
 *           X-Cache:
 *             description: HIT (fresh cache), MISS (fetched from AniList), or STALE (an expired copy, served because AniList failed or the shared request budget is spent)
 *             schema: { type: string, enum: [HIT, MISS, STALE] }
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 anime: { type: object }
 *       400:
 *         description: Invalid id
 *       401:
 *         description: Missing or invalid token
 *       404:
 *         description: AniList has no such anime
 *       429:
 *         description: AniList rate limit reached, or this API's shared AniList request budget is spent, and no expired copy exists. Retry-After is in seconds.
 *       502:
 *         description: AniList failed or returned an error
 */
router.get('/media/:id', async (req, res) => {
    const { id } = AniListMediaParams.parse(req.params)

    await respondWithUpstreamErrors(res, async () => {
        const { value, status } = await cachedUpstream(cacheKey('media', { id }), MEDIA_TIMES, () => fetchMediaDetail(id))
        res.set('X-Cache', status).status(200).send({ anime: value })
    })
})

export default router
