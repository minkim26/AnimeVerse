import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { Link } from 'react-router'
import { X, ExternalLink } from 'lucide-react'
import { useAuth0 } from '@auth0/auth0-react'
import { animeTitle, animeSynopsis, animeStatus, animeStudio, type AniListAnime } from '../services/anilist.ts'
import useWatchlist from '../hooks/useWatchlist.ts'

interface AnimeDetailModalProps {
  anime: AniListAnime
  // Must match the layoutId of the exact card that was clicked (there can be
  // more than one card for the same anime mounted at once, across rows).
  layoutId: string
  onClose: () => void
}

export default function AnimeDetailModal({ anime, layoutId, onClose }: AnimeDetailModalProps) {
  const { isAuthenticated } = useAuth0()
  const { isSaved, add, remove } = useWatchlist()
  const [pending, setPending] = useState(false)

  useEffect(() => {
    function handleKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', handleKey)
    return () => document.removeEventListener('keydown', handleKey)
  }, [onClose])

  const title = animeTitle(anime)
  const poster = anime.coverImage.extraLarge ?? anime.coverImage.large ?? anime.coverImage.medium
  const synopsis = animeSynopsis(anime)
  const status = animeStatus(anime)
  const studio = animeStudio(anime)
  const saved = isSaved(String(anime.id))

  async function toggleWatchlist() {
    setPending(true)
    try {
      if (saved) {
        await remove(String(anime.id))
      } else {
        await add(String(anime.id), title, poster ?? undefined)
      }
    } catch {
      // Best-effort — the button just stays in its pre-toggle state, and
      // the user can try again.
    } finally {
      setPending(false)
    }
  }

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--color-ink)]/70 p-4"
      onClick={onClose}
    >
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: 12 }}
        className="relative w-full max-w-2xl max-h-[85vh] overflow-y-auto bg-[var(--color-surface)] shadow-[var(--shadow-lg)] flex flex-col sm:flex-row"
        style={{ borderRadius: 'var(--radius-card)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute top-3 right-3 z-10 p-2 rounded-[var(--radius-pill)] bg-[var(--color-ink)]/60 text-[var(--color-paper)] hover:bg-[var(--color-ink)]/80 transition-colors"
        >
          <X size={18} />
        </button>

        {poster && (
          <motion.img
            layoutId={layoutId}
            src={poster}
            alt={title}
            className="w-full sm:w-64 shrink-0 object-cover aspect-[2/3]"
          />
        )}

        <div className="flex-1 p-6 flex flex-col gap-4 min-w-0">
          <h2 className="font-display text-2xl font-bold tracking-tight text-[var(--color-ink)]">{title}</h2>

          <div className="flex flex-wrap items-center gap-2 text-xs" style={{ fontFamily: 'var(--font-mono-label)' }}>
            {anime.averageScore !== null && (
              <span className="pill text-[var(--color-ink)]">{anime.averageScore}%</span>
            )}
            {anime.episodes !== null && <span className="pill text-[var(--color-ink)]">{anime.episodes} EP</span>}
            {status && <span className="pill text-[var(--color-ink)]">{status}</span>}
            {studio && <span className="pill text-[var(--color-ink)]">{studio}</span>}
          </div>

          {anime.genres.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {anime.genres.map((genre) => (
                <span
                  key={genre}
                  className="text-[0.65rem] uppercase tracking-wide px-2 py-1 rounded-[var(--radius-pill)] bg-[var(--color-paper)] border border-[var(--color-line)] text-[var(--color-muted)]"
                >
                  {genre}
                </span>
              ))}
            </div>
          )}

          {synopsis && <p className="text-sm text-[var(--color-muted)] leading-relaxed">{synopsis}</p>}

          <div className="mt-auto flex flex-wrap items-center gap-3 pt-2">
            {isAuthenticated ? (
              <button type="button" onClick={toggleWatchlist} disabled={pending} className="btn btn-accent px-5 py-2.5 text-sm disabled:opacity-60">
                {saved ? 'Remove from Watchlist' : 'Add to Watchlist'}
              </button>
            ) : (
              <Link to="/login" className="btn btn-accent px-5 py-2.5 text-sm no-underline">
                Log in to save this
              </Link>
            )}
            <a
              href={`https://anilist.co/anime/${anime.id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-outline px-5 py-2.5 text-sm no-underline inline-flex items-center gap-1.5"
            >
              View full details <ExternalLink size={14} />
            </a>
          </div>
        </div>
      </motion.div>
    </motion.div>
  )
}
