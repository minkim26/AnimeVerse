import { useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import { Trash2 } from 'lucide-react'
import Navbar from '../components/Navbar.tsx'
import Footer from '../components/Footer.tsx'
import AnimeCard from '../components/AnimeCard.tsx'
import AnimeDetailModal from '../components/AnimeDetailModal.tsx'
import usePageMeta from '../hooks/usePageMeta.ts'
import useWatchlist from '../hooks/useWatchlist.ts'
import { animeTitle, type AniListAnime } from '../services/anilist.ts'
import type { WatchlistItem } from '../services/watchlist.ts'

// The stored watchlist row is flatter than AniListAnime (see recommendations.ts
// for the same pattern) — filled in honestly with nulls/empties rather than
// fabricating genres, score, or a synopsis we don't have.
function toAniListAnime(item: WatchlistItem): AniListAnime {
  return {
    id: Number(item.animeId),
    title: { english: item.title ?? 'Untitled', romaji: null },
    coverImage: { medium: item.posterUrl ?? null, large: item.posterUrl ?? null, extraLarge: item.posterUrl ?? null },
    description: null,
    genres: [],
    tags: [],
    averageScore: null,
    episodes: null,
    status: null,
    studios: { nodes: [] },
  }
}

interface Selection {
  anime: AniListAnime
  layoutId: string
}

export default function Watchlist() {
  usePageMeta({
    title: 'Your Watchlist',
    description: 'Anime you have saved to watch later on AnimeVerse.',
  })
  const { items, remove } = useWatchlist()
  const [selection, setSelection] = useState<Selection | null>(null)

  return (
    <div className="theme-rental-wall min-h-screen flex flex-col bg-[var(--color-paper)] text-[var(--color-ink)]">
      <Navbar />
      <main className="flex-1 max-w-6xl mx-auto px-4 py-12 w-full">
        <h1 className="font-display text-3xl uppercase tracking-tight mb-8">Your Watchlist</h1>
        {items.length === 0 ? (
          <p className="text-[var(--color-muted)]">Nothing saved yet — add titles from the shelf as you browse.</p>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4 items-start">
            {items.map((item) => {
              const anime = toAniListAnime(item)
              const layoutId = `watchlist-${item.animeId}`
              return (
                <div key={item.animeId} className="relative">
                  <button
                    type="button"
                    onClick={() => remove(item.animeId).catch(() => {})}
                    aria-label={`Remove ${animeTitle(anime)} from watchlist`}
                    className="absolute top-2 right-2 z-10 p-1.5 rounded-[var(--radius-pill)] bg-[var(--color-ink)]/70 text-[var(--color-paper)] hover:bg-[var(--color-ink)]/90 transition-colors"
                  >
                    <Trash2 size={14} />
                  </button>
                  <AnimeCard anime={anime} layoutId={layoutId} onClick={() => setSelection({ anime, layoutId })} />
                </div>
              )
            })}
          </div>
        )}
      </main>
      <Footer />
      <AnimatePresence>
        {selection && (
          <AnimeDetailModal anime={selection.anime} layoutId={selection.layoutId} onClose={() => setSelection(null)} />
        )}
      </AnimatePresence>
    </div>
  )
}
