import { describe, it, expect, beforeEach, afterAll } from 'vitest'

import redis from './redis.ts'
import { UPSTREAM_BUDGET_PER_MINUTE, blockUpstream, takeUpstreamSlot } from './anilistBudget.ts'
import { resetAniListState } from '../test/helpers.ts'

// Redis's own clock, in ms: the budget script uses it, so tests must too.
async function redisNowMs(): Promise<number> {
    const [seconds, micros] = (await redis.sendCommand(['TIME'])) as string[]
    return Number(seconds) * 1000 + Math.floor(Number(micros) / 1000)
}

describe('upstream budget', () => {
    beforeEach(resetAniListState)
    afterAll(resetAniListState)

    it('grants slots up to the per-minute budget, then says how long to wait', async () => {
        for (let i = 0; i < UPSTREAM_BUDGET_PER_MINUTE; i++) {
            expect(await takeUpstreamSlot()).toBe(0)
        }

        const waitMs = await takeUpstreamSlot()

        expect(waitMs).toBeGreaterThan(0)
        expect(waitMs).toBeLessThanOrEqual(60_000)
    })

    it('frees a slot once the oldest request leaves the 60 second window', async () => {
        const now = await redisNowMs()
        // A full window whose oldest entry is 59.5 seconds old.
        for (let i = 0; i < UPSTREAM_BUDGET_PER_MINUTE; i++) {
            await redis.zAdd('ratelimit:anilist:window', { score: now - 59_500 + i, value: `old-${i}` })
        }

        const waitMs = await takeUpstreamSlot()

        expect(waitMs).toBeGreaterThan(0)
        expect(waitMs).toBeLessThanOrEqual(600)
    })

    it('grants again after old entries age out', async () => {
        const now = await redisNowMs()
        for (let i = 0; i < UPSTREAM_BUDGET_PER_MINUTE; i++) {
            await redis.zAdd('ratelimit:anilist:window', { score: now - 61_000, value: `expired-${i}` })
        }

        expect(await takeUpstreamSlot()).toBe(0)
    })

    describe('blockUpstream', () => {
        it.each([
            ['5', 5_000],
            ['42', 42_000],
            ['999', 120_000],
            ['0', 60_000],
            ['abc', 60_000],
            [null, 60_000]
        ])('Retry-After %s blocks upstream for about %i ms', async (header, expectedMs) => {
            await blockUpstream(header)

            const waitMs = await takeUpstreamSlot()

            expect(waitMs).toBeGreaterThan(expectedMs - 1_500)
            expect(waitMs).toBeLessThanOrEqual(expectedMs)
        })

        it('keeps the longest cooldown when a shorter Retry-After arrives later', async () => {
            await blockUpstream('120')
            const remaining = await blockUpstream('5')

            expect(remaining).toBeGreaterThan(115)
            expect(remaining).toBeLessThanOrEqual(120)
            expect(await takeUpstreamSlot()).toBeGreaterThan(115_000)
        })

        it('extends the cooldown when a longer Retry-After arrives later', async () => {
            await blockUpstream('5')
            const remaining = await blockUpstream('60')

            expect(remaining).toBeGreaterThan(55)
            expect(remaining).toBeLessThanOrEqual(60)
        })

        it('does not spend budget while blocked', async () => {
            await blockUpstream('30')

            await takeUpstreamSlot()

            expect(await redis.zCard('ratelimit:anilist:window')).toBe(0)
        })
    })
})
