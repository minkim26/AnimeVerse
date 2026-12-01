import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import {
  animeTitle,
  animeSynopsis,
  fetchBrowseAnime,
  fetchRandomAnime,
  fetchDiscoverPool,
  clearMediaListCache,
  type AniListAnime,
} from './anilist.ts'

// fetchBrowseAnime's non-Shuffle results are cached; without this, whichever
// test runs first would populate the cache and every later test would
// silently get its result back instead of hitting the mocked fetch.
beforeEach(() => {
  clearMediaListCache()
})

function makeAnime(overrides: Partial<AniListAnime> = {}): AniListAnime {
  return {
    id: 1,
    title: { english: 'Test Anime', romaji: 'Tesuto Anime' },
    coverImage: { medium: null, large: null, extraLarge: null },
    description: null,
    genres: [],
    tags: [],
    averageScore: null,
    episodes: null,
    status: null,
    studios: { nodes: [] },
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

function mockAniListResponse(media: unknown[], hasNextPage = false): Response {
  return {
    ok: true,
    status: 200,
    json: async () => ({ data: { Page: { pageInfo: { hasNextPage }, media } } }),
  } as Response
}

function lastRequestVariables(fetchMock: ReturnType<typeof vi.fn>): Record<string, unknown> {
  const [, options] = fetchMock.mock.calls[0] as [string, { body: string }]
  return JSON.parse(options.body).variables
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('fetchMediaList failure modes', () => {
  it('names the rate limit and retry delay on a 429', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 429,
        statusText: 'Too Many Requests',
        headers: { get: (h: string) => (h === 'Retry-After' ? '47' : null) },
        json: async () => ({}),
      } as unknown as Response),
    )

    await expect(fetchDiscoverPool()).rejects.toThrow(
      'AniList rate limit reached (30 requests/minute) — retry in 47s.',
    )
  })

  it('surfaces a GraphQL error returned with HTTP 200', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ data: null, errors: [{ message: 'Invalid sort value' }] }),
      } as unknown as Response),
    )

    await expect(fetchDiscoverPool()).rejects.toThrow('AniList rejected the query: Invalid sort value')
  })

  it('reports the HTTP status for other non-2xx responses', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        statusText: 'Service Unavailable',
        headers: { get: () => null },
        json: async () => ({}),
      } as unknown as Response),
    )

    await expect(fetchDiscoverPool()).rejects.toThrow('AniList request failed: HTTP 503')
  })

  it('rejects rather than throwing a TypeError on an unexpected shape', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        json: async () => ({ data: {} }),
      } as unknown as Response),
    )

    await expect(fetchDiscoverPool()).rejects.toThrow('AniList returned an unexpected response shape.')
  })
})

describe('fetchRandomAnime', () => {
  it('makes exactly one request and returns a single formatted anime', async () => {
    const pool = [
      {
        id: 1,
        title: { english: 'Test Anime', romaji: null },
        coverImage: { medium: 'med.jpg', large: 'large.jpg', extraLarge: 'xl.jpg' },
        description: 'A <b>test</b> synopsis.',
        genres: [],
        tags: [],
      },
    ]
    const fetchMock = vi.fn().mockResolvedValue(mockAniListResponse(pool))
    vi.stubGlobal('fetch', fetchMock)

    const result = await fetchRandomAnime()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(result).toEqual({
      title: 'Test Anime',
      imageUrl: 'xl.jpg',
      description: 'A test synopsis.',
    })
  })

  it('falls back to a lower-resolution cover when extraLarge is missing', async () => {
    const pool = [
      {
        id: 2,
        title: { english: 'No XL Anime', romaji: null },
        coverImage: { medium: 'med.jpg', large: 'large.jpg', extraLarge: null },
        description: 'Synopsis.',
        genres: [],
        tags: [],
      },
    ]
    const fetchMock = vi.fn().mockResolvedValue(mockAniListResponse(pool))
    vi.stubGlobal('fetch', fetchMock)

    const result = await fetchRandomAnime()

    expect(result.imageUrl).toBe('large.jpg')
  })
})

describe('fetchDiscoverPool', () => {
  it('makes exactly one request and returns up to 50 results', async () => {
    const pool = Array.from({ length: 50 }, (_, i) => ({ id: i }))
    const fetchMock = vi.fn().mockResolvedValue(mockAniListResponse(pool))
    vi.stubGlobal('fetch', fetchMock)

    const result = await fetchDiscoverPool()

    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(result).toHaveLength(50)
  })
})

describe('fetchBrowseAnime adult content filtering', () => {
  it('filters isAdult and the Ecchi genre by default', async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockAniListResponse([]))
    vi.stubGlobal('fetch', fetchMock)

    await fetchBrowseAnime({ page: 1, genres: [], sort: 'Popularity', search: '', showAdultContent: false })

    const variables = lastRequestVariables(fetchMock)
    expect(variables.isAdult).toBe(false)
    expect(variables.genre_not_in).toEqual(['Ecchi'])
  })

  it('applies no adult-content filter when showAdultContent is true', async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockAniListResponse([]))
    vi.stubGlobal('fetch', fetchMock)

    await fetchBrowseAnime({ page: 1, genres: [], sort: 'Popularity', search: '', showAdultContent: true })

    const variables = lastRequestVariables(fetchMock)
    expect(variables.isAdult).toBeUndefined()
    expect(variables.genre_not_in).toBeUndefined()
  })
})

describe('fetchBrowseAnime sorting', () => {
  it('maps each non-Shuffle sort label to its AniList MediaSort value', async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockAniListResponse([]))
    vi.stubGlobal('fetch', fetchMock)

    await fetchBrowseAnime({ page: 1, genres: [], sort: 'Highest Rated', search: '', showAdultContent: false })

    expect(lastRequestVariables(fetchMock).sort).toEqual(['SCORE_DESC'])
  })

  it('maps Shuffle to POPULARITY_DESC with a random page instead of the caller\'s page', async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockAniListResponse([]))
    vi.stubGlobal('fetch', fetchMock)

    await fetchBrowseAnime({ page: 1, genres: [], sort: 'Shuffle', search: '', showAdultContent: false })

    const variables = lastRequestVariables(fetchMock)
    expect(variables.sort).toEqual(['POPULARITY_DESC'])
    expect(variables.page).toBeGreaterThanOrEqual(1)
    expect(variables.page).toBeLessThanOrEqual(20)
  })
})

describe('fetchBrowseAnime genres and search', () => {
  it('forwards genres and trimmed search text', async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockAniListResponse([]))
    vi.stubGlobal('fetch', fetchMock)

    await fetchBrowseAnime({
      page: 1,
      genres: ['Action', 'Comedy'],
      sort: 'Popularity',
      search: '  Frieren  ',
      showAdultContent: false,
    })

    const variables = lastRequestVariables(fetchMock)
    expect(variables.genre_in).toEqual(['Action', 'Comedy'])
    expect(variables.search).toBe('Frieren')
  })

  it('omits genre_in and search when neither is set', async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockAniListResponse([]))
    vi.stubGlobal('fetch', fetchMock)

    await fetchBrowseAnime({ page: 1, genres: [], sort: 'Popularity', search: '   ', showAdultContent: false })

    const variables = lastRequestVariables(fetchMock)
    expect(variables.genre_in).toBeUndefined()
    expect(variables.search).toBeUndefined()
  })
})

describe('fetchBrowseAnime pagination', () => {
  it('returns hasNextPage and the page of results from the response', async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockAniListResponse([{ id: 1 }], true))
    vi.stubGlobal('fetch', fetchMock)

    const result = await fetchBrowseAnime({ page: 1, genres: [], sort: 'Popularity', search: '', showAdultContent: false })

    expect(result.hasNextPage).toBe(true)
    expect(result.anime).toHaveLength(1)
  })

  it('requests the given page for non-Shuffle sorts', async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockAniListResponse([]))
    vi.stubGlobal('fetch', fetchMock)

    await fetchBrowseAnime({ page: 3, genres: [], sort: 'Newest', search: '', showAdultContent: false })

    expect(lastRequestVariables(fetchMock).page).toBe(3)
  })
})

describe('fetchBrowseAnime caching', () => {
  it('serves a repeated non-Shuffle query from cache', async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockAniListResponse([{ id: 1 }]))
    vi.stubGlobal('fetch', fetchMock)
    const opts = { page: 1, genres: ['Action'], sort: 'Popularity' as const, search: '', showAdultContent: false }

    await fetchBrowseAnime(opts)
    await fetchBrowseAnime(opts)

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('treats a changed genre selection as a new cache entry', async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockAniListResponse([]))
    vi.stubGlobal('fetch', fetchMock)

    await fetchBrowseAnime({ page: 1, genres: ['Action'], sort: 'Popularity', search: '', showAdultContent: false })
    await fetchBrowseAnime({ page: 1, genres: ['Comedy'], sort: 'Popularity', search: '', showAdultContent: false })

    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('treats the same genres selected in a different order as the same cache entry', async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockAniListResponse([]))
    vi.stubGlobal('fetch', fetchMock)

    await fetchBrowseAnime({ page: 1, genres: ['Action', 'Comedy'], sort: 'Popularity', search: '', showAdultContent: false })
    await fetchBrowseAnime({ page: 1, genres: ['Comedy', 'Action'], sort: 'Popularity', search: '', showAdultContent: false })

    expect(fetchMock).toHaveBeenCalledTimes(1)
  })

  it('never caches Shuffle results, even with identical options', async () => {
    const fetchMock = vi.fn().mockResolvedValue(mockAniListResponse([]))
    vi.stubGlobal('fetch', fetchMock)
    const opts = { page: 1, genres: [], sort: 'Shuffle' as const, search: '', showAdultContent: false }

    await fetchBrowseAnime(opts)
    await fetchBrowseAnime(opts)

    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
})
