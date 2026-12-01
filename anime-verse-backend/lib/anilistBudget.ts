import { randomUUID } from 'crypto'

import redis from './redis.ts'

/*
 * The shared budget for calls to AniList, which allows 30 requests per
 * minute per IP. Every upstream call from this app (the /anilist proxy and
 * the verification worker) takes a slot here first, so together they stay
 * under that limit. 25 leaves headroom for clock skew and the seed script,
 * which makes its own requests.
 *
 * This is a sliding-window log rather than a token bucket: a bucket that
 * refills at R per second allows a burst of its capacity plus 60R in any
 * minute, so it can't be both bursty and strictly under 30. A log of
 * timestamps guarantees at most 25 requests in any rolling 60 seconds.
 */
export const UPSTREAM_BUDGET_PER_MINUTE = 25

const WINDOW_KEY = 'ratelimit:anilist:window'
const BLOCKED_KEY = 'ratelimit:anilist:blocked'
const WINDOW_MS = 60_000

// Used when AniList's Retry-After is missing or unusable.
const DEFAULT_BLOCK_SECONDS = 60
const MAX_BLOCK_SECONDS = 120

/*
 * One atomic step: if AniList told us to back off, report how long is left;
 * otherwise drop entries older than the window and take a slot if the log is
 * under budget. Returns 0 when a slot was taken, else the milliseconds until
 * one may free up. Uses Redis's own clock (TIME) so every API instance and
 * the worker agree on "now"; each entry is unique so simultaneous requests
 * don't overwrite each other.
 */
const TAKE_SLOT = `
local blockedMs = redis.call('PTTL', KEYS[2])
if blockedMs > 0 then return blockedMs end
local t = redis.call('TIME')
local now = t[1] * 1000 + math.floor(t[2] / 1000)
redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now - ${WINDOW_MS})
if redis.call('ZCARD', KEYS[1]) < tonumber(ARGV[1]) then
    redis.call('ZADD', KEYS[1], now, now .. ':' .. ARGV[2])
    redis.call('PEXPIRE', KEYS[1], ${WINDOW_MS})
    return 0
end
local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
return oldest[2] + ${WINDOW_MS} - now
`

/*
 * Sets the block to last ARGV[1] seconds unless a longer one is already in
 * place, so concurrent 429s with different Retry-After values can't shorten
 * each other. Returns the milliseconds left either way.
 */
const EXTEND_BLOCK = `
local requestedMs = tonumber(ARGV[1]) * 1000
local remainingMs = redis.call('PTTL', KEYS[1])
if remainingMs < requestedMs then
    redis.call('SET', KEYS[1], '1', 'PX', requestedMs)
    return requestedMs
end
return remainingMs
`

/* Takes one slot if the budget allows. Returns 0 if taken, else ms until one may free up. */
export async function takeUpstreamSlot(): Promise<number> {
    const waitMs = await redis.eval(TAKE_SLOT, {
        keys: [WINDOW_KEY, BLOCKED_KEY],
        arguments: [String(UPSTREAM_BUDGET_PER_MINUTE), randomUUID()]
    })
    return Number(waitMs)
}

/*
 * AniList answered 429: stop calling it until its Retry-After has passed.
 * The header is whole seconds; anything missing, non-numeric, or
 * non-positive falls back to a default, and the wait is capped so a bad
 * value can't lock the proxy out for long. Returns the seconds left on the
 * block, which is what clients should be told to wait. An existing longer
 * block is kept.
 */
export async function blockUpstream(retryAfterHeader: string | null): Promise<number> {
    const seconds = Number(retryAfterHeader)
    const blockFor = Number.isFinite(seconds) && seconds > 0 ? Math.min(Math.ceil(seconds), MAX_BLOCK_SECONDS) : DEFAULT_BLOCK_SECONDS
    const remainingMs = await redis.eval(EXTEND_BLOCK, { keys: [BLOCKED_KEY], arguments: [String(blockFor)] })
    return Math.ceil(Number(remainingMs) / 1000)
}
