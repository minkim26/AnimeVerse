/*
 * A stand-in for AniList's GraphQL endpoint, for CI's e2e job
 * (set ANILIST_API_URL=http://localhost:4010 on the backend).
 *
 * It answers the three query shapes lib/anilistServer.ts sends: a Page list
 * (search and deck), a Media lookup (verification worker and detail), and
 * HTTP 404 with `Media: null` for an unknown id, like the real API.
 * Every page exists and ids are unique per page, so Load More always adds
 * cards. Covers are data: URIs because the frontend's CSP only allows
 * 'self', https: and data: images.
 */
import { createServer } from 'node:http'
import tagVocabulary from '../data/anilistTags.json' with { type: 'json' }

const PORT = 4010 // matches ANILIST_API_URL in ci.yml
const LAST_PAGE = 5

function cover(id: number): string {
    const hue = (id * 47) % 360
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="230" height="326"><rect width="100%" height="100%" fill="hsl(${hue},45%,40%)"/></svg>`
    return `data:image/svg+xml,${encodeURIComponent(svg)}`
}

function media(id: number, genres: string[] = []) {
    const image = cover(id)
    return {
        id,
        title: { english: `Mock Anime ${id}`, romaji: `Mokku Anime ${id}` },
        coverImage: { medium: image, large: image, extraLarge: image },
        description: `Mock synopsis for <i>anime ${id}</i>.<br><br>Not real data.`,
        genres: [...new Set([...genres, 'Comedy'])],
        tags: [0, 1, 2].map((offset) => ({
            name: tagVocabulary[(id + offset) % tagVocabulary.length]!,
            rank: 90 - offset * 10
        })),
        isAdult: false
    }
}

function answer(raw: string): { status: number; body: unknown } {
    let request: { query?: string; variables?: Record<string, unknown> }
    try {
        request = JSON.parse(raw)
    } catch {
        return { status: 400, body: { errors: [{ message: 'invalid JSON body' }] } }
    }
    const { query = '', variables = {} } = request
    if (query.includes('Page(')) {
        const page = Number(variables.page ?? 1)
        const perPage = Number(variables.perPage ?? 24)
        const genres = (variables.genre_in as string[] | undefined) ?? []
        const items = Array.from({ length: perPage }, (_, i) => media((page - 1) * perPage + i + 1, genres))
        return { status: 200, body: { data: { Page: { pageInfo: { hasNextPage: page < LAST_PAGE }, media: items } } } }
    }
    if (query.includes('Media(')) {
        const id = Number(variables.id)
        if (!(id >= 1 && id < 1_000_000)) {
            return { status: 404, body: { data: { Media: null } } }
        }
        const detail = {
            ...media(id),
            averageScore: 80,
            episodes: 12,
            status: 'FINISHED',
            season: 'SPRING',
            seasonYear: 2020,
            studios: { nodes: [{ name: 'Mock Studio' }] },
            trailer: null
        }
        return { status: 200, body: { data: { Media: detail } } }
    }
    return { status: 400, body: { errors: [{ message: 'mock-anilist does not know this query' }] } }
}

createServer((req, res) => {
    let raw = ''
    req.on('data', (chunk) => (raw += chunk))
    req.on('end', () => {
        const { status, body } = answer(raw)
        res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body))
    })
}).listen(PORT, () => console.log(`mock-anilist listening on :${PORT}`))
