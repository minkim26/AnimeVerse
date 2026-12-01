import { getJSON, invalidate, setJSON } from './cache.ts'
import { AniListNotFoundError, AniListUpstreamError } from './anilistServer.ts'

/*
 * Read-through cache for the /anilist proxy. On top of a plain TTL cache it
 * adds two protections for AniList's 30 requests per minute:
 *
 *  - Coalescing: concurrent requests for the same missing key share one
 *    AniList call.
 *  - Stale data: each entry stays in Redis well past its fresh period. If
 *    AniList then fails, rate limits us, or our budget is spent, the old copy
 *    is served instead of an error.
 */
export type CacheStatus = 'HIT' | 'MISS' | 'STALE'

export interface Cached<T> {
    value: T
    status: CacheStatus
}

interface Envelope<T> {
    value: T
    // Epoch ms. After this the entry is stale: refreshed on the next request,
    // but still served if the refresh fails.
    freshUntil: number
}

export interface CacheTimes {
    // How long an entry is fresh.
    freshSeconds: number
    // How long it stays in Redis in total, so it can still be served as stale. Keep this
    // short for operations whose keys come from free-form input (search text, ids): every
    // distinct key costs one upstream request, but lives this long.
    keepSeconds: number
}

// ponytail: in-process, so it only coalesces within one API instance. Production
// runs a single `api` container; move this to a Redis lock if that changes.
const inFlight = new Map<string, Promise<Cached<unknown>>>()

export async function cachedUpstream<T>(key: string, times: CacheTimes, fetcher: () => Promise<T>): Promise<Cached<T>> {
    const entry = await getJSON<Envelope<T>>(key)
    if (entry && entry.freshUntil > Date.now()) {
        return { value: entry.value, status: 'HIT' }
    }

    const pending = inFlight.get(key)
    if (pending) return pending as Promise<Cached<T>>

    const request = refresh(key, times, fetcher, entry).finally(() => inFlight.delete(key))
    inFlight.set(key, request)
    return request
}

async function refresh<T>(
    key: string,
    times: CacheTimes,
    fetcher: () => Promise<T>,
    stale: Envelope<T> | null
): Promise<Cached<T>> {
    try {
        const value = await fetcher()
        await setJSON(key, { value, freshUntil: Date.now() + times.freshSeconds * 1000 } satisfies Envelope<T>, times.keepSeconds)
        return { value, status: 'MISS' }
    } catch (err) {
        // Only an AniList failure falls back to the old copy. A "not found" is a
        // real answer, so the old copy is dropped (or a later failure would
        // serve a removed anime as stale), and anything else is a bug the
        // caller should see.
        if (err instanceof AniListNotFoundError) {
            await invalidate(key)
        } else if (stale && err instanceof AniListUpstreamError) {
            return { value: stale.value, status: 'STALE' }
        }
        throw err
    }
}
