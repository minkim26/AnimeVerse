import * as z from 'zod'

export const Preferences = z.object({
    genres: z
        .array(z.string().max(50, { error: 'Genre names must be 50 characters or less.' }))
        .max(50, { error: 'You can select up to 50 genres.' })
        .default([]),
    showAdultContent: z.boolean().default(false)
})

export const WatchlistItem = z.object({
    animeId: z.string().min(1).max(100),
    title: z.string().max(500).optional(),
    posterUrl: z.url().max(2000).optional()
})

export const Review = z.object({
    animeId: z.string().min(1).max(100),
    rating: z.int().min(1).max(5),
    reviewText: z.string().min(1).max(5000)
})

export const SwipeActionValue = z.enum(['SKIP', 'LIKE', 'LOVE'])

/*
 * /anilist proxy inputs. These schemas are the allowlist: nothing outside
 * them can reach AniList's GraphQL endpoint, and the bounded values keep the
 * Redis key space small. Query-string values arrive as strings, so numbers
 * are coerced and booleans parsed explicitly (z.coerce.boolean() would turn
 * "false" into true).
 */
// Kept in sync by hand with BROWSE_GENRES in the frontend's src/services/anilist.ts.
const ANILIST_GENRES = [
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
    'Thriller'
] as const

// Kept in sync by hand with BROWSE_SORTS in the frontend; Shuffle is this app's own sentinel.
const ANILIST_SORTS = ['Popularity', 'Highest Rated', 'Newest', 'Shuffle'] as const

export const ANILIST_MAX_PAGE = 50

const ShowAdultContent = z
    .enum(['true', 'false'], { error: 'showAdultContent must be true or false.' })
    .default('false')
    .transform((value) => value === 'true')

export const AniListSearchQuery = z.object({
    // Comma-separated, e.g. ?genres=Action,Comedy (Express's default query parser doesn't build arrays from genres[]).
    genres: z
        .string()
        .default('')
        .transform((value) => (value === '' ? [] : value.split(',')))
        .pipe(z.array(z.enum(ANILIST_GENRES, { error: 'Unknown genre.' })).max(ANILIST_GENRES.length)),
    sort: z.enum(ANILIST_SORTS, { error: 'Unknown sort.' }).default('Popularity'),
    page: z.coerce.number({ error: 'page must be a number.' }).int().min(1).max(ANILIST_MAX_PAGE).default(1),
    q: z.string().trim().max(100, { error: 'Search text must be 100 characters or less.' }).default(''),
    showAdultContent: ShowAdultContent
})

export const AniListDeckQuery = z.object({
    showAdultContent: ShowAdultContent
})

export const AniListMediaParams = z.object({
    id: z.coerce
        .number({ error: 'id must be a number.' })
        .int({ error: 'id must be an integer.' })
        .positive()
        .max(2_147_483_647)
})

export const Swipe = z.object({
    animeId: z.int().positive().max(2_147_483_647),
    action: SwipeActionValue,
    anime: z.object({
        title: z.string().min(1).max(500),
        posterUrl: z.url().nullable(),
        synopsis: z.string().max(5000),
        tags: z
            .array(
                z.object({
                    name: z.string().min(1).max(100),
                    rank: z.number().min(0).max(100)
                })
            )
            .max(100),
        isAdult: z.boolean()
    })
})
