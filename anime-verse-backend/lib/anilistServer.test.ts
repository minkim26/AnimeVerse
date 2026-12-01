import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'

import redis from './redis.ts'
import { UPSTREAM_BUDGET_PER_MINUTE } from './anilistBudget.ts'
import { AniListRateLimitError, fetchAnimeById, fetchMediaPage } from './anilistServer.ts'
import { resetAniListState } from '../test/helpers.ts'

function mockAniListResponse(body: unknown, status = 200): void {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce({
        ok: status >= 200 && status < 300,
        status,
        json: async () => body
    } as Response)
}

// Fills the shared budget with entries whose oldest slot frees up in about `msUntilFree`.
async function fillBudget(msUntilFree: number): Promise<void> {
    const [seconds, micros] = (await redis.sendCommand(['TIME'])) as string[]
    const now = Number(seconds) * 1000 + Math.floor(Number(micros) / 1000)
    for (let i = 0; i < UPSTREAM_BUDGET_PER_MINUTE; i++) {
        await redis.zAdd('ratelimit:anilist:window', { score: now - 60_000 + msUntilFree + i, value: `fill-${i}` })
    }
}

describe('upstream budget', () => {
    beforeEach(resetAniListState)

    afterEach(async () => {
        vi.restoreAllMocks()
        await resetAniListState()
    })

    it('makes a request that does not wait fail fast when the budget is spent', async () => {
        const spy = vi.spyOn(globalThis, 'fetch')
        await fillBudget(30_000)

        await expect(fetchMediaPage({ page: 1, perPage: 1 })).rejects.toBeInstanceOf(AniListRateLimitError)
        expect(spy).not.toHaveBeenCalled()
    })

    it('makes the verification worker wait for a free slot instead of failing', async () => {
        mockAniListResponse({
            data: { Media: { id: 8, title: { english: 'Waited', romaji: null }, coverImage: {}, description: '', genres: [], tags: [], isAdult: false } }
        })
        await fillBudget(1_000)

        const startedAt = Date.now()
        const result = await fetchAnimeById(8)

        expect(result.title).toBe('Waited')
        expect(Date.now() - startedAt).toBeGreaterThanOrEqual(800)
    })

    it('gives up waiting after a bounded time so the message can go to the DLQ', async () => {
        const spy = vi.spyOn(globalThis, 'fetch')
        await fillBudget(120_000)

        await expect(fetchAnimeById(9)).rejects.toBeInstanceOf(AniListRateLimitError)
        expect(spy).not.toHaveBeenCalled()
    })
})

describe('fetchAnimeById', () => {
    beforeEach(resetAniListState)

    afterEach(async () => {
        vi.restoreAllMocks()
        await resetAniListState()
    })

    it('strips HTML from the description and prefers the English title', async () => {
        mockAniListResponse({
            data: {
                Media: {
                    id: 1,
                    title: { english: 'Test Anime', romaji: 'Tesuto Anime' },
                    coverImage: { medium: 'med.jpg', large: 'large.jpg', extraLarge: 'xl.jpg' },
                    description: 'A story about <b>friendship</b>.<br>Really.',
                    genres: ['Adventure'],
                    tags: [{ name: 'Isekai', rank: 92 }],
                    isAdult: false
                }
            }
        })

        const result = await fetchAnimeById(1)

        expect(result.title).toBe('Test Anime')
        expect(result.posterUrl).toBe('large.jpg')
        expect(result.synopsis).toBe('A story about friendship. Really.')
        expect(result.tags).toEqual([{ name: 'Isekai', rank: 92 }])
        expect(result.isAdult).toBe(false)
    })

    it('falls back to the romaji title when no English title exists', async () => {
        mockAniListResponse({
            data: {
                Media: {
                    id: 2,
                    title: { english: null, romaji: 'Tesuto Anime' },
                    coverImage: { medium: 'med.jpg', large: null, extraLarge: null },
                    description: null,
                    genres: [],
                    tags: [],
                    isAdult: false
                }
            }
        })

        const result = await fetchAnimeById(2)

        expect(result.title).toBe('Tesuto Anime')
        expect(result.posterUrl).toBe('med.jpg')
        expect(result.synopsis).toBe('')
    })

    it('treats Ecchi-tagged anime as adult even when AniList\'s own isAdult flag is false', async () => {
        mockAniListResponse({
            data: {
                Media: {
                    id: 3,
                    title: { english: 'Fanservice Anime', romaji: null },
                    coverImage: { medium: null, large: null, extraLarge: null },
                    description: '',
                    genres: ['Ecchi'],
                    tags: [],
                    isAdult: false
                }
            }
        })

        const result = await fetchAnimeById(3)

        expect(result.isAdult).toBe(true)
    })

    it('throws when AniList responds with a non-2xx status', async () => {
        mockAniListResponse({}, 500)

        await expect(fetchAnimeById(4)).rejects.toThrow('HTTP 500')
    })

    it('treats an HTTP 404 (how AniList answers an unknown id) as no Media', async () => {
        mockAniListResponse({ errors: [{ message: 'Not Found.', status: 404 }], data: { Media: null } }, 404)

        await expect(fetchAnimeById(7)).rejects.toThrow('no Media')
    })

    it('throws when AniList reports a GraphQL error', async () => {
        mockAniListResponse({ errors: [{ message: 'Invalid id' }] })

        await expect(fetchAnimeById(5)).rejects.toThrow('Invalid id')
    })

    it('throws when AniList has no Media for the given id', async () => {
        mockAniListResponse({ data: { Media: null } })

        await expect(fetchAnimeById(6)).rejects.toThrow('no Media')
    })
})
