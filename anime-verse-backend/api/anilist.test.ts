import { describe, it, expect, vi, beforeAll, beforeEach, afterAll, afterEach } from 'vitest'
import request from 'supertest'

import app from '../app.ts'
import redis from '../lib/redis.ts'
import { UPSTREAM_BUDGET_PER_MINUTE, takeUpstreamSlot } from '../lib/anilistBudget.ts'
import { createTestUser, resetAniListState, type TestUser } from '../test/helpers.ts'

function upstreamResponse(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
    return {
        ok: status >= 200 && status < 300,
        status,
        headers: { get: (name: string) => headers[name] ?? null },
        json: async () => body
    } as unknown as Response
}

function mediaItem(id: number) {
    return {
        id,
        title: { english: `Anime ${id}`, romaji: null },
        coverImage: { medium: 'm.jpg', large: 'l.jpg', extraLarge: 'xl.jpg' },
        description: 'A synopsis.',
        genres: ['Action'],
        tags: [{ name: 'Isekai', rank: 80 }],
        isAdult: false
    }
}

function pageBody(ids: number[], hasNextPage = true) {
    return { data: { Page: { pageInfo: { hasNextPage }, media: ids.map(mediaItem) } } }
}

function mockUpstream(response: Response) {
    return vi.spyOn(globalThis, 'fetch').mockResolvedValue(response)
}

// The first fetch() call's parsed GraphQL request body.
function sentGraphQL(spy: ReturnType<typeof mockUpstream>, call = 0): { query: string; variables: Record<string, unknown> } {
    const init = spy.mock.calls[call]![1] as RequestInit
    return JSON.parse(init.body as string)
}

// Spends the whole shared upstream budget, so the next AniList call is refused.
async function exhaustBudget(): Promise<void> {
    for (let i = 0; i < UPSTREAM_BUDGET_PER_MINUTE + 1; i++) await takeUpstreamSlot()
}

// Marks every cached response as past its fresh period (still stored, so still servable as stale).
async function expireCachedResponses(): Promise<void> {
    for (const key of await redis.keys('cache:anilist:v2:*')) {
        const entry = JSON.parse((await redis.get(key))!)
        entry.freshUntil = 0
        await redis.set(key, JSON.stringify(entry), { EX: 3600 })
    }
}

describe('/anilist proxy', () => {
    let user: TestUser

    beforeAll(async () => {
        user = await createTestUser(app)
    })

    afterAll(async () => {
        await user.cleanup()
    })

    beforeEach(resetAniListState)

    afterEach(async () => {
        vi.restoreAllMocks()
        await resetAniListState()
    })

    const get = (path: string) => request(app).get(path).set('Authorization', `Bearer ${user.token}`)

    describe('auth', () => {
        it.each(['/anilist/search', '/anilist/deck', '/anilist/random', '/anilist/media/1'])(
            'requires authentication on %s',
            async (path) => {
                const res = await request(app).get(path)
                expect(res.status).toBe(401)
            }
        )
    })

    describe('GET /anilist/search', () => {
        it('returns the page and serves a repeat request from Redis without calling AniList', async () => {
            const spy = mockUpstream(upstreamResponse(pageBody([1, 2])))

            const first = await get('/anilist/search?q=cache-hit-test')
            const second = await get('/anilist/search?q=cache-hit-test')

            expect(first.status).toBe(200)
            expect(first.body.anime.map((a: { id: number }) => a.id)).toEqual([1, 2])
            expect(first.body.hasNextPage).toBe(true)
            expect(second.body).toEqual(first.body)
            expect(spy).toHaveBeenCalledTimes(1)
        })

        it('maps the same genres in a different order to one cache entry', async () => {
            const spy = mockUpstream(upstreamResponse(pageBody([1])))

            await get('/anilist/search?genres=Comedy,Action')
            await get('/anilist/search?genres=Action,Comedy')

            expect(spy).toHaveBeenCalledTimes(1)
            expect(sentGraphQL(spy).variables.genre_in).toEqual(['Action', 'Comedy'])
        })

        it('hides adult content by default and includes it only when asked', async () => {
            const spy = mockUpstream(upstreamResponse(pageBody([1])))

            await get('/anilist/search')
            await get('/anilist/search?showAdultContent=true')

            const hidden = sentGraphQL(spy, 0).variables
            expect(hidden.isAdult).toBe(false)
            expect(hidden.genre_not_in).toEqual(['Ecchi'])
            const shown = sentGraphQL(spy, 1).variables
            expect(shown.isAdult).toBeUndefined()
            expect(shown.genre_not_in).toBeUndefined()
            expect(spy).toHaveBeenCalledTimes(2)
        })

        it('stops offering a next page at the page cap', async () => {
            mockUpstream(upstreamResponse(pageBody([1], true)))

            const beforeCap = await get('/anilist/search?q=page-cap&page=49')
            const atCap = await get('/anilist/search?q=page-cap&page=50')

            expect(beforeCap.body.hasNextPage).toBe(true)
            expect(atCap.body.hasNextPage).toBe(false)
        })

        it('maps the sort label to AniList and fixes perPage on the server', async () => {
            const spy = mockUpstream(upstreamResponse(pageBody([1])))

            await get('/anilist/search?sort=Highest%20Rated&page=3&perPage=500')

            const vars = sentGraphQL(spy).variables
            expect(vars.sort).toEqual(['SCORE_DESC'])
            expect(vars.page).toBe(3)
            expect(vars.perPage).toBe(24)
        })

        it('samples a random page for Shuffle', async () => {
            vi.spyOn(Math, 'random').mockReturnValue(0.5)
            const spy = mockUpstream(upstreamResponse(pageBody([1])))

            await get('/anilist/search?sort=Shuffle&page=7')

            const vars = sentGraphQL(spy).variables
            expect(vars.page).toBe(11)
            expect(vars.sort).toEqual(['POPULARITY_DESC'])
        })

        it.each([
            ['an unknown genre', 'genres=NotAGenre'],
            ['an unknown sort', 'sort=Sneaky'],
            ['page 0', 'page=0'],
            ['a non-integer page', 'page=1.5'],
            ['a page above the cap', 'page=9999'],
            ['an over-long search', `q=${'a'.repeat(101)}`],
            ['a non-boolean showAdultContent', 'showAdultContent=maybe']
        ])('rejects %s with 400 and never calls AniList', async (_label, qs) => {
            const spy = mockUpstream(upstreamResponse(pageBody([1])))
            const res = await get(`/anilist/search?${qs}`)
            expect(res.status).toBe(400)
            expect(spy).not.toHaveBeenCalled()
        })

        it('cannot be used to send arbitrary GraphQL', async () => {
            const spy = mockUpstream(upstreamResponse(pageBody([1])))

            await get(`/anilist/search?${new URLSearchParams({ query: '{ Viewer { id } }', variables: '{}' })}`)
            const post = await request(app)
                .post('/anilist/search')
                .set('Authorization', `Bearer ${user.token}`)
                .send({ query: '{ Viewer { id } }' })

            expect(post.status).toBe(404)
            expect(spy).toHaveBeenCalledTimes(1)
            expect(sentGraphQL(spy).query).not.toContain('Viewer')
        })
    })

    describe('GET /anilist/deck and /anilist/random', () => {
        it('deck shares one cached upstream page per random page number', async () => {
            vi.spyOn(Math, 'random').mockReturnValue(0)
            const spy = mockUpstream(upstreamResponse(pageBody([1, 2, 3])))

            const first = await get('/anilist/deck')
            const second = await get('/anilist/deck')

            expect(first.status).toBe(200)
            expect(first.body.anime).toHaveLength(3)
            expect(second.body).toEqual(first.body)
            expect(spy).toHaveBeenCalledTimes(1)
            const vars = sentGraphQL(spy).variables
            expect(vars.page).toBe(1)
            expect(vars.perPage).toBe(50)
            expect(vars.sort).toEqual(['POPULARITY_DESC'])
        })

        it('random returns a single anime picked from the cached deck page', async () => {
            vi.spyOn(Math, 'random').mockReturnValue(0)
            const spy = mockUpstream(upstreamResponse(pageBody([10, 11, 12])))

            await get('/anilist/deck')
            const res = await get('/anilist/random')

            expect(res.status).toBe(200)
            expect(res.body.anime.id).toBe(10)
            expect(spy).toHaveBeenCalledTimes(1)
        })
    })

    describe('GET /anilist/media/:id', () => {
        it('returns the detail fields and caches the result', async () => {
            const detail = {
                ...mediaItem(5),
                averageScore: 84,
                episodes: 12,
                status: 'FINISHED',
                season: 'FALL',
                seasonYear: 2020,
                studios: { nodes: [{ name: 'Studio X' }] },
                trailer: { id: 'abc123', site: 'youtube' }
            }
            const spy = mockUpstream(upstreamResponse({ data: { Media: detail } }))

            const first = await get('/anilist/media/5')
            const second = await get('/anilist/media/5')

            expect(first.status).toBe(200)
            expect(first.body.anime).toEqual(detail)
            expect(second.body).toEqual(first.body)
            expect(spy).toHaveBeenCalledTimes(1)
            expect(sentGraphQL(spy).variables).toEqual({ id: 5 })
        })

        it.each(['abc', '0', '-3', '1.5', '99999999999'])('rejects id %s with 400', async (id) => {
            const spy = mockUpstream(upstreamResponse({ data: { Media: null } }))
            const res = await get(`/anilist/media/${id}`)
            expect(res.status).toBe(400)
            expect(spy).not.toHaveBeenCalled()
        })

        it('returns 404 when AniList has no such anime, and does not cache that', async () => {
            const spy = mockUpstream(upstreamResponse({ data: { Media: null } }))

            const first = await get('/anilist/media/777')
            const second = await get('/anilist/media/777')

            expect(first.status).toBe(404)
            expect(second.status).toBe(404)
            expect(spy).toHaveBeenCalledTimes(2)
        })
    })

    describe('upstream failures', () => {
        it('returns 404 for a nonexistent id when AniList answers with HTTP 404 (its real behavior)', async () => {
            // Captured from live AniList: HTTP 404 with an errors array and data.Media null.
            const spy = mockUpstream(
                upstreamResponse({ errors: [{ message: 'Not Found.', status: 404 }], data: { Media: null } }, 404)
            )

            const first = await get('/anilist/media/2000000000')
            const second = await get('/anilist/media/2000000000')

            expect(first.status).toBe(404)
            expect(second.status).toBe(404)
            expect(spy).toHaveBeenCalledTimes(2)
        })

        it('still returns 502 for an upstream 404 on search, where it does not mean "not found"', async () => {
            mockUpstream(upstreamResponse({}, 404))

            const res = await get('/anilist/search?q=search-404')

            expect(res.status).toBe(502)
        })

        it('returns 502 when the response body cannot be read as JSON', async () => {
            mockUpstream({
                ok: true,
                status: 200,
                headers: { get: () => null },
                json: async () => {
                    throw new SyntaxError('Unexpected end of JSON input')
                }
            } as unknown as Response)

            const res = await get('/anilist/search?q=truncated-body')

            expect(res.status).toBe(502)
        })

        it('returns 502 on an upstream 5xx and does not cache it', async () => {
            const spy = vi
                .spyOn(globalThis, 'fetch')
                .mockResolvedValueOnce(upstreamResponse({}, 500))
                .mockResolvedValue(upstreamResponse(pageBody([1])))

            const failed = await get('/anilist/search?q=fail-then-recover')
            const recovered = await get('/anilist/search?q=fail-then-recover')

            expect(failed.status).toBe(502)
            expect(recovered.status).toBe(200)
            expect(spy).toHaveBeenCalledTimes(2)
        })

        it('returns 502 when the request to AniList itself fails (network error or timeout)', async () => {
            vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('fetch failed'))

            const res = await get('/anilist/search?q=network-down')

            expect(res.status).toBe(502)
        })

        it('returns 502 when AniList reports GraphQL errors, and does not cache it', async () => {
            const spy = vi
                .spyOn(globalThis, 'fetch')
                .mockResolvedValueOnce(upstreamResponse({ errors: [{ message: 'boom' }], data: null }))
                .mockResolvedValue(upstreamResponse(pageBody([1])))

            const failed = await get('/anilist/search?q=graphql-error')
            const recovered = await get('/anilist/search?q=graphql-error')

            expect(failed.status).toBe(502)
            expect(recovered.status).toBe(200)
            expect(spy).toHaveBeenCalledTimes(2)
        })

        it('passes an upstream 429 through with Retry-After', async () => {
            mockUpstream(upstreamResponse({}, 429, { 'Retry-After': '42' }))

            const res = await get('/anilist/search?q=rate-limited')

            expect(res.status).toBe(429)
            expect(res.headers['retry-after']).toBe('42')
        })
    })

    describe('X-Cache and per-user limit', () => {
        it('reports MISS on the first request and HIT on the second', async () => {
            mockUpstream(upstreamResponse(pageBody([1])))

            const first = await get('/anilist/search?q=x-cache')
            const second = await get('/anilist/search?q=x-cache')

            expect(first.headers['x-cache']).toBe('MISS')
            expect(second.headers['x-cache']).toBe('HIT')
        })

        it('applies a per-user rate limit', async () => {
            mockUpstream(upstreamResponse(pageBody([1])))

            const res = await get('/anilist/search?q=limiter')

            expect(res.headers['ratelimit-limit']).toBe('300')
        })
    })

    describe('request coalescing', () => {
        const slowUpstream = (response: Response) =>
            vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
                await new Promise((resolve) => setTimeout(resolve, 100))
                return response
            })

        it('makes one AniList call for 10 concurrent identical misses', async () => {
            const spy = slowUpstream(upstreamResponse(pageBody([1, 2])))

            const responses = await Promise.all(Array.from({ length: 10 }, () => get('/anilist/search?q=coalesce')))

            expect(responses.map((r) => r.status)).toEqual(Array(10).fill(200))
            expect(spy).toHaveBeenCalledTimes(1)
        })

        it('does not let one failed shared request poison the next one', async () => {
            const spy = slowUpstream(upstreamResponse({}, 500))

            const failed = await Promise.all(Array.from({ length: 3 }, () => get('/anilist/search?q=coalesce-fail')))
            spy.mockResolvedValue(upstreamResponse(pageBody([1])))
            const recovered = await get('/anilist/search?q=coalesce-fail')

            expect(failed.map((r) => r.status)).toEqual([502, 502, 502])
            expect(recovered.status).toBe(200)
        })
    })

    describe('stale data', () => {
        it.each([
            ['a 429', () => upstreamResponse({}, 429, { 'Retry-After': '30' })],
            ['a 5xx', () => upstreamResponse({}, 503)],
            ['a GraphQL error', () => upstreamResponse({ errors: [{ message: 'boom' }], data: null })]
        ])('serves the expired copy with X-Cache: STALE when AniList answers with %s', async (_label, failure) => {
            const spy = mockUpstream(upstreamResponse(pageBody([1, 2])))
            const first = await get('/anilist/search?q=stale')
            await expireCachedResponses()
            spy.mockResolvedValue(failure())

            const second = await get('/anilist/search?q=stale')

            expect(second.status).toBe(200)
            expect(second.headers['x-cache']).toBe('STALE')
            expect(second.body).toEqual(first.body)
            expect(spy).toHaveBeenCalledTimes(2)
        })

        it('serves the expired copy when the network call itself fails', async () => {
            const spy = mockUpstream(upstreamResponse(pageBody([1])))
            await get('/anilist/search?q=stale-network')
            await expireCachedResponses()
            spy.mockRejectedValue(new TypeError('fetch failed'))

            const res = await get('/anilist/search?q=stale-network')

            expect(res.headers['x-cache']).toBe('STALE')
        })

        it('serves the expired copy without calling AniList when the budget is spent', async () => {
            const spy = mockUpstream(upstreamResponse(pageBody([1])))
            await get('/anilist/search?q=stale-budget')
            await expireCachedResponses()
            await exhaustBudget()

            const res = await get('/anilist/search?q=stale-budget')

            expect(res.status).toBe(200)
            expect(res.headers['x-cache']).toBe('STALE')
            expect(spy).toHaveBeenCalledTimes(1)
        })

        it('forgets an anime once AniList says it does not exist, so it is never served stale later', async () => {
            const spy = mockUpstream(upstreamResponse({ data: { Media: mediaItem(11) } }))
            await get('/anilist/media/11')
            await expireCachedResponses()
            spy.mockResolvedValueOnce(upstreamResponse({ data: { Media: null } }, 404))
            const removed = await get('/anilist/media/11')
            spy.mockResolvedValue(upstreamResponse({}, 503))

            const afterwards = await get('/anilist/media/11')

            expect(removed.status).toBe(404)
            expect(afterwards.status).toBe(502)
            expect(afterwards.headers['x-cache']).toBeUndefined()
        })

        it('keeps free-form search entries for an hour only, to bound Redis memory', async () => {
            mockUpstream(upstreamResponse(pageBody([1])))
            await get('/anilist/search?q=retention')

            const [key] = await redis.keys('cache:anilist:v2:search:*')
            const ttl = await redis.ttl(key!)

            expect(ttl).toBeGreaterThan(3_000)
            expect(ttl).toBeLessThanOrEqual(3_600)
        })

        it('refreshes an expired copy normally when AniList is healthy', async () => {
            const spy = mockUpstream(upstreamResponse(pageBody([1])))
            await get('/anilist/search?q=refresh')
            await expireCachedResponses()

            const res = await get('/anilist/search?q=refresh')

            expect(res.headers['x-cache']).toBe('MISS')
            expect(spy).toHaveBeenCalledTimes(2)
        })

        it('does not serve a stale copy of an anime AniList says does not exist', async () => {
            const spy = mockUpstream(upstreamResponse({ data: { Media: mediaItem(9) } }))
            await get('/anilist/media/9')
            await expireCachedResponses()
            spy.mockResolvedValue(upstreamResponse({ data: { Media: null } }, 404))

            const res = await get('/anilist/media/9')

            expect(res.status).toBe(404)
        })
    })

    describe('upstream budget and Retry-After', () => {
        it('returns 429 with a whole-second Retry-After and no AniList call when the budget is spent and nothing is cached', async () => {
            const spy = mockUpstream(upstreamResponse(pageBody([1])))
            await exhaustBudget()

            const res = await get('/anilist/search?q=budget-spent')

            expect(res.status).toBe(429)
            expect(res.headers['retry-after']).toMatch(/^\d+$/)
            expect(Number(res.headers['retry-after'])).toBeGreaterThanOrEqual(1)
            expect(Number(res.headers['retry-after'])).toBeLessThanOrEqual(60)
            expect(spy).not.toHaveBeenCalled()
        })

        it('stops calling AniList while it has asked us to wait', async () => {
            const spy = mockUpstream(upstreamResponse({}, 429, { 'Retry-After': '30' }))

            const first = await get('/anilist/search?q=blocked-a')
            const second = await get('/anilist/search?q=blocked-b')

            expect(first.status).toBe(429)
            expect(second.status).toBe(429)
            expect(Number(second.headers['retry-after'])).toBeLessThanOrEqual(30)
            expect(spy).toHaveBeenCalledTimes(1)
        })

        it('still backs off when Retry-After is missing or unusable', async () => {
            const spy = mockUpstream(upstreamResponse({}, 429, { 'Retry-After': 'soon' }))

            const first = await get('/anilist/search?q=bad-header-a')
            const second = await get('/anilist/search?q=bad-header-b')

            expect(first.headers['retry-after']).toBe('60')
            expect(second.status).toBe(429)
            expect(spy).toHaveBeenCalledTimes(1)
        })

        it('never sends more than the budget to AniList in a burst of distinct requests', async () => {
            const spy = mockUpstream(upstreamResponse(pageBody([1])))

            const responses = await Promise.all(
                Array.from({ length: UPSTREAM_BUDGET_PER_MINUTE + 10 }, (_, i) => get(`/anilist/search?q=burst-${i}`))
            )

            expect(spy.mock.calls.length).toBeLessThanOrEqual(UPSTREAM_BUDGET_PER_MINUTE)
            expect(responses.filter((r) => r.status === 429)).toHaveLength(
                UPSTREAM_BUDGET_PER_MINUTE + 10 - spy.mock.calls.length
            )
        })
    })
})
