import type { AnimeCacheInput } from './animeCache.ts'
import type { AniListTag } from './tagVector.ts'
import { blockUpstream, takeUpstreamSlot } from './anilistBudget.ts'

const ANILIST_API_URL = 'https://graphql.anilist.co'

const MEDIA_BY_ID_QUERY = `
    query ($id: Int) {
        Media(id: $id, type: ANIME) {
            id
            title { english romaji }
            coverImage { medium large extraLarge }
            description(asHtml: false)
            genres
            tags { name rank }
            isAdult
        }
    }
`

/*
 * Kept in sync by hand with MEDIA_LIST_QUERY in the frontend's
 * src/services/anilist.ts (separate npm packages, nothing to import across).
 * Backs the /anilist proxy's search and deck endpoints.
 */
const MEDIA_LIST_QUERY = `
    query (
        $page: Int
        $perPage: Int
        $genre_in: [String]
        $genre_not_in: [String]
        $isAdult: Boolean
        $sort: [MediaSort]
        $search: String
    ) {
        Page(page: $page, perPage: $perPage) {
            pageInfo {
                hasNextPage
            }
            media(
                genre_in: $genre_in
                genre_not_in: $genre_not_in
                isAdult: $isAdult
                sort: $sort
                search: $search
                type: ANIME
            ) {
                id
                title { english romaji }
                coverImage { medium large extraLarge }
                description(asHtml: false)
                genres
                tags { name rank }
                isAdult
            }
        }
    }
`

/*
 * The detail page's fields are all requested up front so the cached shape
 * doesn't have to change when that page ships.
 */
const MEDIA_DETAIL_QUERY = `
    query ($id: Int) {
        Media(id: $id, type: ANIME) {
            id
            title { english romaji }
            coverImage { medium large extraLarge }
            description(asHtml: false)
            genres
            tags { name rank }
            isAdult
            averageScore
            episodes
            status
            season
            seasonYear
            studios(isMain: true) { nodes { name } }
            trailer { id site }
        }
    }
`

interface AniListMedia {
    id: number
    title: { english: string | null; romaji: string | null }
    coverImage: { medium: string | null; large: string | null; extraLarge: string | null }
    description: string | null
    genres: string[]
    tags: AniListTag[]
    isAdult: boolean | null
}

export interface AniListMediaDetail extends AniListMedia {
    averageScore: number | null
    episodes: number | null
    status: string | null
    season: string | null
    seasonYear: number | null
    studios: { nodes: { name: string }[] }
    trailer: { id: string | null; site: string | null } | null
}

export interface MediaListVariables {
    page: number
    perPage: number
    genre_in?: string[]
    genre_not_in?: string[]
    isAdult?: boolean
    sort?: string[]
    search?: string
}

interface MediaPage {
    media: AniListMedia[]
    hasNextPage: boolean
}

/*
 * Any failure talking to AniList: network error, timeout, non-2xx, GraphQL
 * errors, or an unexpected response shape. The /anilist routes turn this
 * into a 502; anything that isn't one of these classes is a bug on our side
 * and is left to app.ts's 500 handler.
 */
export class AniListUpstreamError extends Error {}

/* AniList said "slow down". retryAfter is its Retry-After header, verbatim. */
export class AniListRateLimitError extends AniListUpstreamError {
    retryAfter: string | null

    constructor(retryAfter: string | null) {
        super('AniList rate limit reached')
        this.retryAfter = retryAfter
    }
}

/* AniList answered fine but has no Media for the requested id. */
export class AniListNotFoundError extends Error {
    constructor(id: number) {
        super(`AniList has no Media for id ${id}`)
    }
}

function stripSynopsisHtml(description: string | null): string {
    if (!description) return ''
    return description
        .replace(/<br\s*\/?>/gi, ' ')
        .replace(/<[^>]+>/g, '')
        .replace(/\s+/g, ' ')
        .trim()
}

interface RequestOptions {
    // The id being looked up: an HTTP 404 then means "no such anime".
    notFoundId?: number
    // Wait for a free slot in the shared budget instead of failing (the verification worker).
    waitForSlot?: boolean
}

// The longest the worker will wait for a slot before giving up and letting its message go to the DLQ.
const MAX_SLOT_WAIT_MS = 60_000

/*
 * Takes a slot from the shared upstream budget. Callers serving a user
 * request fail fast with a 429-style error (the proxy then serves stale data
 * or tells the client when to retry); the worker has nobody waiting on it, so
 * it sleeps until a slot frees up, within a bound.
 */
async function takeSlot(wait: boolean | undefined): Promise<void> {
    const deadline = Date.now() + MAX_SLOT_WAIT_MS
    for (;;) {
        const waitMs = await takeUpstreamSlot()
        if (waitMs === 0) return
        if (!wait || Date.now() + waitMs > deadline) {
            throw new AniListRateLimitError(String(Math.ceil(waitMs / 1000)))
        }
        await new Promise((resolve) => setTimeout(resolve, waitMs))
    }
}

/*
 * The one place that talks to AniList's GraphQL endpoint. Throws on any
 * failure (rate limit, HTTP error, GraphQL error) so callers never cache or
 * return a half-answer; GraphQL reports query-level failures as a 200 with
 * an `errors` array, so response.ok alone isn't enough.
 */
async function anilistRequest<T>(query: string, variables: object, options: RequestOptions = {}): Promise<T> {
    const { notFoundId, waitForSlot } = options
    await takeSlot(waitForSlot)

    let response: Response
    try {
        response = await fetch(ANILIST_API_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ query, variables }),
            signal: AbortSignal.timeout(30_000)
        })
    } catch (err) {
        throw new AniListUpstreamError(`AniList request failed: ${err instanceof Error ? err.message : 'network error'}`)
    }

    if (response.status === 429) {
        const blockedSeconds = await blockUpstream(response.headers.get('Retry-After'))
        throw new AniListRateLimitError(String(blockedSeconds))
    }
    // AniList answers a lookup for a nonexistent id with HTTP 404 (plus
    // data.Media: null), not a 200, so callers that pass an id get it as "not found".
    if (response.status === 404 && notFoundId !== undefined) throw new AniListNotFoundError(notFoundId)
    if (!response.ok) {
        throw new AniListUpstreamError(`AniList request failed: HTTP ${response.status}`)
    }

    // fetch() resolves before the body is read, so a truncated body or a
    // timeout mid-read rejects here, outside the try/catch around fetch().
    const json = (await response.json().catch((err) => {
        throw new AniListUpstreamError(`AniList response failed: ${err.message}`)
    })) as { data?: T; errors?: { message: string }[] }
    if (json.errors?.length) {
        throw new AniListUpstreamError(`AniList rejected the query: ${json.errors[0]!.message}`)
    }
    if (!json.data) {
        throw new AniListUpstreamError('AniList returned an unexpected response shape')
    }
    return json.data
}

export async function fetchMediaPage(variables: MediaListVariables): Promise<MediaPage> {
    const data = await anilistRequest<{ Page?: { media?: AniListMedia[]; pageInfo?: { hasNextPage?: boolean } } }>(
        MEDIA_LIST_QUERY,
        variables
    )
    const media = data.Page?.media
    if (!media) {
        throw new AniListUpstreamError('AniList returned an unexpected response shape')
    }
    return { media, hasNextPage: data.Page?.pageInfo?.hasNextPage ?? false }
}

export async function fetchMediaDetail(id: number): Promise<AniListMediaDetail> {
    const data = await anilistRequest<{ Media?: AniListMediaDetail | null }>(MEDIA_DETAIL_QUERY, { id }, { notFoundId: id })
    if (!data.Media) {
        throw new AniListNotFoundError(id)
    }
    return data.Media
}

/*
 * fetchAnimeById — server-side caller for the anime-cache verification
 * worker (consumer.ts). Deliberately duplicates src/services/anilist.ts's
 * title/posterUrl/synopsis/isAdult derivation (frontend and backend are
 * separate npm packages, nothing to import across) so a "verified" row
 * matches what a fresh client-side fetch would have produced.
 *
 * Throws on any failure — HTTP error, GraphQL error, or a missing Media
 * (the anime was removed from AniList) — so the caller (consumer.ts's
 * message handler) can nack the message to the DLQ, same convention as
 * processThumbnailMessage.
 */
export async function fetchAnimeById(id: number): Promise<Omit<AnimeCacheInput, 'id'>> {
    const data = await anilistRequest<{ Media?: AniListMedia | null }>(MEDIA_BY_ID_QUERY, { id }, { notFoundId: id, waitForSlot: true })
    const media = data.Media
    if (!media) {
        throw new AniListNotFoundError(id)
    }

    return {
        title: media.title.english ?? media.title.romaji ?? 'Untitled',
        posterUrl: media.coverImage.large ?? media.coverImage.medium ?? null,
        synopsis: stripSynopsisHtml(media.description),
        tags: media.tags,
        isAdult: (media.isAdult ?? false) || media.genres.includes('Ecchi')
    }
}
