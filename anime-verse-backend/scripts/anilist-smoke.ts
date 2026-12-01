/*
 * Nightly check (anilist-smoke.yml) that real AniList still answers the
 * queries lib/anilistServer.ts sends, in the shape it parses. The PR e2e job
 * runs against scripts/mock-anilist.ts, so nothing else would notice AniList
 * changing its API. Needs REDIS_URL because every upstream call takes a slot
 * from the shared budget. A failed assertion rejects the top-level await,
 * which exits non-zero; the Redis client would keep a passing run alive, so
 * success exits explicitly.
 */
import assert from 'node:assert/strict'
import { AniListNotFoundError, fetchMediaDetail, fetchMediaPage } from '../lib/anilistServer.ts'

const { media, hasNextPage } = await fetchMediaPage({ page: 1, perPage: 5, sort: ['POPULARITY_DESC'], isAdult: false })
assert.ok(media.length > 0, 'the popularity list is empty')
// fetchMediaPage turns a missing pageInfo.hasNextPage into false, so only `true` proves AniList still sends it.
assert.equal(hasNextPage, true, 'page 1 of 5 popular titles should have a next page')
for (const anime of media) {
    assert.ok(anime.title.english ?? anime.title.romaji, `anime ${anime.id} has no title`)
    assert.ok(anime.coverImage.large, `anime ${anime.id} has no cover`)
    assert.ok(Array.isArray(anime.tags), `anime ${anime.id} has no tags array`)
}

// Cowboy Bebop. Its id is stable, so a failure here means the query or the response changed.
const detail = await fetchMediaDetail(1)
assert.equal(detail.id, 1)
assert.ok(Array.isArray(detail.genres) && detail.genres.length > 0)
assert.ok(Array.isArray(detail.studios.nodes))

// AniList answers an unknown id with HTTP 404, not a 200 with null; the proxy relies on that.
await assert.rejects(fetchMediaDetail(2_147_483_647), AniListNotFoundError)

console.log('AniList smoke test passed')
process.exit(0)
