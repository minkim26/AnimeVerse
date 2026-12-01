import { Router, type Response } from 'express'

import { requireAuth } from '../lib/auth.ts'
import { getOrSetJSON } from '../lib/cache.ts'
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

const SEARCH_PER_PAGE = 24
const DECK_PER_PAGE = 50

const SEARCH_TTL_SECONDS = 10 * 60
const DECK_TTL_SECONDS = 60 * 60
const MEDIA_TTL_SECONDS = 24 * 60 * 60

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
 * different order) share one entry. Params are already validated and
 * bounded by the Zod allowlist, so the key space can't be inflated.
 */
function cacheKey(operation: string, params: object): string {
    return `cache:anilist:${operation}:${JSON.stringify(params)}`
}

/*
 * Maps AniList failures to HTTP responses; anything else (a Redis failure,
 * a bug) is rethrown for app.ts's 500 handler. Nothing is cached on failure
 * because getOrSetJSON only writes after its fetcher resolves.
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
    return getOrSetJSON(cacheKey('deck', { page, adult: showAdultContent }), DECK_TTL_SECONDS, () =>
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
 *         description: AniList rate limit reached (Retry-After passed through)
 *       502:
 *         description: AniList failed or returned an error
 */
router.get('/search', requireAuth, async (req, res) => {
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
        const { media, hasNextPage } = await getOrSetJSON(
            cacheKey('search', { page, sort: variables.sort, genres, q: query.q, adult: query.showAdultContent }),
            SEARCH_TTL_SECONDS,
            () => fetchMediaPage(variables)
        )
        // Past the page cap the next request would be a 400, so don't offer one.
        res.status(200).send({ anime: media, hasNextPage: hasNextPage && page < ANILIST_MAX_PAGE })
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
 *         description: AniList rate limit reached (Retry-After passed through)
 *       502:
 *         description: AniList failed or returned an error
 */
router.get('/deck', requireAuth, async (req, res) => {
    const { showAdultContent } = AniListDeckQuery.parse(req.query)

    await respondWithUpstreamErrors(res, async () => {
        const { media } = await fetchRandomDeckPage(showAdultContent)
        res.status(200).send({ anime: media })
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
 *         description: AniList rate limit reached (Retry-After passed through)
 *       502:
 *         description: AniList failed or returned an error
 */
router.get('/random', requireAuth, async (req, res) => {
    const { showAdultContent } = AniListDeckQuery.parse(req.query)

    await respondWithUpstreamErrors(res, async () => {
        const { media } = await fetchRandomDeckPage(showAdultContent)
        const anime = media[Math.floor(Math.random() * media.length)]
        if (!anime) {
            res.status(404).send({ error: 'Anime not found' })
            return
        }
        res.status(200).send({ anime })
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
 *         description: AniList rate limit reached (Retry-After passed through)
 *       502:
 *         description: AniList failed or returned an error
 */
router.get('/media/:id', requireAuth, async (req, res) => {
    const { id } = AniListMediaParams.parse(req.params)

    await respondWithUpstreamErrors(res, async () => {
        const anime = await getOrSetJSON(cacheKey('media', { id }), MEDIA_TTL_SECONDS, () => fetchMediaDetail(id))
        res.status(200).send({ anime })
    })
})

export default router
