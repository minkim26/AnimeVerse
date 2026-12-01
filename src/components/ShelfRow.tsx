import { useEffect, useState } from 'react'
import AnimeCard from './AnimeCard.tsx'
import useInView from '../hooks/useInView.ts'
import { fetchBrowseAnime, type AniListAnime, type BrowseSortLabel } from '../services/anilist.ts'

interface ShelfRowProps {
  label: string
  sort: BrowseSortLabel
  genre?: string
  showAdultContent: boolean
  onSelect: (anime: AniListAnime, layoutId: string) => void
}

type RowState =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; items: AniListAnime[]; page: number; hasNextPage: boolean; loadingMore: boolean }

// Remounted with a fresh key each time the row grows, so its one-shot
// useInView re-arms for the new end of the row instead of firing once ever.
function LoadMoreSentinel({ onVisible }: { onVisible: () => void }) {
  const { ref, inView } = useInView<HTMLDivElement>(0.1)
  useEffect(() => {
    if (inView) onVisible()
  }, [inView, onVisible])
  return <div ref={ref} className="w-px shrink-0" aria-hidden="true" />
}

export default function ShelfRow({ label, sort, genre, showAdultContent, onSelect }: ShelfRowProps) {
  const [state, setState] = useState<RowState>({ status: 'loading' })

  useEffect(() => {
    let cancelled = false
    fetchBrowseAnime({ page: 1, genres: genre ? [genre] : [], sort, search: '', showAdultContent })
      .then(({ anime, hasNextPage }) => {
        if (!cancelled) setState({ status: 'ready', items: anime, page: 1, hasNextPage, loadingMore: false })
      })
      .catch(() => {
        if (!cancelled) setState({ status: 'error' })
      })
    return () => {
      cancelled = true
    }
  }, [sort, genre, showAdultContent])

  function loadMore() {
    if (state.status !== 'ready' || !state.hasNextPage || state.loadingMore) return
    const nextPage = state.page + 1
    setState({ ...state, loadingMore: true })
    fetchBrowseAnime({ page: nextPage, genres: genre ? [genre] : [], sort, search: '', showAdultContent })
      .then(({ anime, hasNextPage }) => {
        setState((s) =>
          s.status === 'ready' ? { ...s, items: [...s.items, ...anime], page: nextPage, hasNextPage, loadingMore: false } : s,
        )
      })
      .catch(() => {
        setState((s) => (s.status === 'ready' ? { ...s, loadingMore: false } : s))
      })
  }

  return (
    <section className="relative pb-5">
      <h2 className="font-display text-lg sm:text-xl uppercase tracking-tight text-[var(--color-ink)] mb-3 px-4 sm:px-0">
        {label}
      </h2>

      {state.status === 'error' && (
        <p className="text-sm text-[var(--color-muted)] px-4 sm:px-0">Couldn't load this shelf right now.</p>
      )}

      {(state.status === 'loading' || state.status === 'ready') && (
        <div className="flex gap-3 overflow-x-auto px-4 sm:px-0 pb-2 -mx-4 sm:mx-0">
          {state.status === 'loading'
            ? Array.from({ length: 8 }, (_, i) => (
                <div
                  key={i}
                  className="shrink-0 w-[140px] sm:w-[160px] aspect-[2/3] rounded-[var(--radius-tile)] bg-[var(--color-line)] animate-pulse"
                />
              ))
            : state.items.map((anime) => {
                const layoutId = `${label}-${anime.id}`
                return (
                  <div key={anime.id} className="shrink-0 w-[140px] sm:w-[160px]">
                    <AnimeCard anime={anime} layoutId={layoutId} onClick={() => onSelect(anime, layoutId)} />
                  </div>
                )
              })}
          {state.status === 'ready' && state.hasNextPage && <LoadMoreSentinel key={state.items.length} onVisible={loadMore} />}
        </div>
      )}

      {/* The shelf's ledge: a hairline plus a soft shadow reading as a lip
          under the row, not a literal wood texture, to stay in the Rental
          Wall world's laminate-and-fluorescent-light material language. */}
      <div
        className="h-2 mt-1"
        style={{
          borderBottom: '2px solid var(--color-line)',
          boxShadow: '0 6px 10px -8px var(--color-ink)',
        }}
      />
    </section>
  )
}
