import { describe, it, expect, vi, beforeAll, afterEach } from 'vitest'
import { setAccessTokenGetter } from './api.ts'
import {
  animeTitle,
  animeSynopsis,
  fetchBrowseAnime,
  fetchRandomAnime,
  fetchDiscoverPool,
  type AniListAnime,
} from './anilist.ts'

function makeAnime(overrides: Partial<AniListAnime> = {}): AniListAnime {
  return {
    id: 1,
    title: { english: 'Test Anime', romaji: 'Tesuto Anime' },
    coverImage: { medium: null, large: null, extraLarge: null },
    description: null,
    genres: [],
    tags: [],
    ...overrides,
  }
}

describe('animeTitle', () => {
  it('prefers the English title when present', () => {
    expect(animeTitle(makeAnime())).toBe('Test Anime')
  })

  it('falls back to the romaji title when English is null', () => {
    expect(animeTitle(makeAnime({ title: { english: null, romaji: 'Tesuto Anime' } }))).toBe('Tesuto Anime')
  })

  it('falls back to "Untitled" when both titles are null', () => {
    expect(animeTitle(makeAnime({ title: { english: null, romaji: null } }))).toBe('Untitled')
  })
})

describe('animeSynopsis', () => {
  it('strips AniList HTML tags despite asHtml: false', () => {
    const html =
      'The fourth season of <i>Tensei Shitara Slime Datta Ken</i>.<br><br>\nDemon Lord Rimuru...'
    expect(animeSynopsis(makeAnime({ description: html }))).toBe(
      'The fourth season of Tensei Shitara Slime Datta Ken. Demon Lord Rimuru...',
    )
  })

  it('returns an empty string when description is null', () => {
    expect(animeSynopsis(makeAnime({ description: null }))).toBe('')
  })
})

// These tests assert on the request's path and query string, not the full
// URL: api.ts bakes in VITE_API_URL when it loads, which differs between a
// dev machine and CI.
beforeAll(() => {
  setAccessTokenGetter(async () => 'test-token')
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function mockProxy(body: unknown, status = 200) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response)
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

function lastRequest(fetchMock: ReturnType<typeof vi.fn>) {
  const [url, init] = fetchMock.mock.calls[0] as [string, { headers: Record<string, string> }]
  const parsed = new URL(url, 'http://placeholder')
  // Drop whatever VITE_API_URL contributed (a host locally, the literal "undefined" in CI).
  const path = parsed.pathname.slice(parsed.pathname.indexOf('/anilist'))
  return { path, query: parsed.searchParams, headers: init.headers }
}

describe('requests to the proxy', () => {
  it('sends the Auth0 access token', async () => {
    const fetchMock = mockProxy({ anime: [] })

    await fetchDiscoverPool()

    expect(lastRequest(fetchMock).headers.Authorization).toBe('Bearer test-token')
  })

  it('turns a proxy error into an error carrying the server message', async () => {
    mockProxy({ error: 'AniList rate limit reached. Try again shortly.' }, 429)

    await expect(fetchDiscoverPool()).rejects.toThrow('AniList rate limit reached. Try again shortly.')
  })
})

describe('adult content', () => {
  const browse = (showAdultContent?: boolean) =>
    fetchBrowseAnime({ page: 1, genres: [], sort: 'Popularity', search: '', showAdultContent: showAdultContent ?? false })

  it.each([
    ['fetchRandomAnime', fetchRandomAnime, { anime: makeAnime() }],
    ['fetchDiscoverPool', fetchDiscoverPool, { anime: [] }],
    ['fetchBrowseAnime', browse, { anime: [], hasNextPage: false }],
  ])('%s hides adult content by default and asks for it only when allowed', async (_name, fetchFn, body) => {
    const hidden = mockProxy(body)
    await fetchFn()
    expect(lastRequest(hidden).query.get('showAdultContent')).toBe('false')

    const shown = mockProxy(body)
    await fetchFn(true)
    expect(lastRequest(shown).query.get('showAdultContent')).toBe('true')
  })
})

describe('fetchRandomAnime', () => {
  it('makes exactly one request and returns a single formatted anime', async () => {
    const fetchMock = mockProxy({
      anime: makeAnime({
        title: { english: 'Test Anime', romaji: null },
        coverImage: { medium: 'med.jpg', large: 'large.jpg', extraLarge: 'xl.jpg' },
        description: 'A <b>test</b> synopsis.',
      }),
    })

    const result = await fetchRandomAnime()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(lastRequest(fetchMock).path).toBe('/anilist/random')
    expect(result).toEqual({
      title: 'Test Anime',
      imageUrl: 'xl.jpg',
      description: 'A test synopsis.',
    })
  })

  it('falls back to a lower-resolution cover when extraLarge is missing', async () => {
    mockProxy({
      anime: makeAnime({ coverImage: { medium: 'med.jpg', large: 'large.jpg', extraLarge: null } }),
    })

    const result = await fetchRandomAnime()

    expect(result.imageUrl).toBe('large.jpg')
  })
})

describe('fetchDiscoverPool', () => {
  it('makes exactly one request and returns the deck', async () => {
    const pool = Array.from({ length: 50 }, (_, i) => makeAnime({ id: i }))
    const fetchMock = mockProxy({ anime: pool })

    const result = await fetchDiscoverPool()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(lastRequest(fetchMock).path).toBe('/anilist/deck')
    expect(result).toHaveLength(50)
  })
})

describe('fetchBrowseAnime', () => {
  const base = { page: 1, genres: [], sort: 'Popularity' as const, search: '', showAdultContent: false }

  it('requests /anilist/search and returns the page and hasNextPage from the response', async () => {
    const fetchMock = mockProxy({ anime: [makeAnime()], hasNextPage: true })

    const result = await fetchBrowseAnime(base)

    expect(lastRequest(fetchMock).path).toBe('/anilist/search')
    expect(result.hasNextPage).toBe(true)
    expect(result.anime).toHaveLength(1)
  })

  it('sends the sort label as-is, including Shuffle', async () => {
    for (const sort of ['Highest Rated', 'Newest', 'Shuffle'] as const) {
      const fetchMock = mockProxy({ anime: [], hasNextPage: false })
      await fetchBrowseAnime({ ...base, sort })
      expect(lastRequest(fetchMock).query.get('sort')).toBe(sort)
    }
  })

  it('sends page 1 for Shuffle, which the proxy would ignore but still validates (1 to 50)', async () => {
    const fetchMock = mockProxy({ anime: [], hasNextPage: true })

    await fetchBrowseAnime({ ...base, sort: 'Shuffle', page: 60 })

    expect(lastRequest(fetchMock).query.get('page')).toBe('1')
  })

  it('sends the requested page', async () => {
    const fetchMock = mockProxy({ anime: [], hasNextPage: false })

    await fetchBrowseAnime({ ...base, page: 3 })

    expect(lastRequest(fetchMock).query.get('page')).toBe('3')
  })

  it('sends genres comma-separated and the trimmed search text', async () => {
    const fetchMock = mockProxy({ anime: [], hasNextPage: false })

    await fetchBrowseAnime({ ...base, genres: ['Action', 'Slice of Life'], search: '  Frieren  ' })

    const { query } = lastRequest(fetchMock)
    expect(query.get('genres')).toBe('Action,Slice of Life')
    expect(query.get('q')).toBe('Frieren')
  })

  it('omits genres and search when neither is set', async () => {
    const fetchMock = mockProxy({ anime: [], hasNextPage: false })

    await fetchBrowseAnime({ ...base, search: '   ' })

    const { query } = lastRequest(fetchMock)
    expect(query.has('genres')).toBe(false)
    expect(query.has('q')).toBe(false)
  })

  it('cuts search text to the 100 characters the proxy accepts', async () => {
    const fetchMock = mockProxy({ anime: [], hasNextPage: false })

    await fetchBrowseAnime({ ...base, search: 'a'.repeat(150) })

    expect(lastRequest(fetchMock).query.get('q')).toHaveLength(100)
  })
})
