import { apiRequest } from './api.ts'

export interface AniListAnime {
  id: number
  title: { english: string | null; romaji: string | null }
  coverImage: { medium: string | null; large: string | null; extraLarge: string | null }
  description: string | null
  genres: string[]
  tags: { name: string; rank: number }[]
  isAdult?: boolean
}

export function animeTitle(anime: AniListAnime): string {
  return anime.title.english ?? anime.title.romaji ?? 'Untitled'
}

export function animeSynopsis(anime: AniListAnime): string {
  if (!anime.description) return ''
  return anime.description
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

// Everything below goes through the backend's /anilist proxy, which applies the adult-content
// filter when showAdultContent is false. Failures arrive as ApiError with a readable message.

export async function fetchRandomAnime(
  showAdultContent = false,
): Promise<{ title: string; imageUrl: string; description: string }> {
  const { anime } = await apiRequest<{ anime: AniListAnime }>(`/anilist/random?showAdultContent=${showAdultContent}`, {
    auth: true,
  })
  return {
    title: animeTitle(anime),
    imageUrl: anime.coverImage.extraLarge ?? anime.coverImage.large ?? anime.coverImage.medium ?? '',
    description: animeSynopsis(anime),
  }
}

// Powers the Discover swipe deck: one request for a pool of popular titles.
// Discover.tsx filters out already-swiped ids client-side.
export async function fetchDiscoverPool(showAdultContent = false): Promise<AniListAnime[]> {
  const { anime } = await apiRequest<{ anime: AniListAnime[] }>(`/anilist/deck?showAdultContent=${showAdultContent}`, {
    auth: true,
  })
  return anime
}

// Only the keys are used (Explore lists them); the proxy maps each label to an AniList sort.
export const BROWSE_SORTS = {
  Popularity: 'POPULARITY_DESC',
  'Highest Rated': 'SCORE_DESC',
  Newest: 'START_DATE_DESC',
  Shuffle: 'SHUFFLE',
} as const

export type BrowseSortLabel = keyof typeof BROWSE_SORTS

export const BROWSE_GENRES = [
  'Action',
  'Adventure',
  'Comedy',
  'Drama',
  'Ecchi',
  'Fantasy',
  'Horror',
  'Mahou Shoujo',
  'Mecha',
  'Music',
  'Mystery',
  'Psychological',
  'Romance',
  'Sci-Fi',
  'Slice of Life',
  'Sports',
  'Supernatural',
  'Thriller',
] as const

interface BrowseAnimeOptions {
  page: number
  genres: string[]
  sort: BrowseSortLabel
  search: string
  showAdultContent: boolean
}

// Explore's Browse & Search. "Shuffle" isn't a real AniList sort: the proxy
// samples a random page for it, ignoring `page`, instead of paginating.
export async function fetchBrowseAnime(
  opts: BrowseAnimeOptions,
): Promise<{ anime: AniListAnime[]; hasNextPage: boolean }> {
  const params = new URLSearchParams({
    sort: opts.sort,
    // Shuffle ignores the page, but the proxy still rejects anything outside 1 to 50, which
    // Explore's Load More counter would pass after 50 clicks.
    page: String(opts.sort === 'Shuffle' ? 1 : opts.page),
    showAdultContent: String(opts.showAdultContent),
  })
  if (opts.genres.length > 0) params.set('genres', opts.genres.join(','))
  // The proxy rejects search text over 100 characters.
  const search = opts.search.trim().slice(0, 100)
  if (search) params.set('q', search)

  return apiRequest(`/anilist/search?${params}`, { auth: true })
}
