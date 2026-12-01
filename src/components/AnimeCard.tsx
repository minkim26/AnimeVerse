import { useState } from 'react'
import { motion } from 'framer-motion'
import { animeTitle, animeSynopsis, type AniListAnime } from '../services/anilist.ts'

interface AnimeCardProps {
  anime: AniListAnime
  // When passed, replaces the built-in synopsis toggle (used by ShelfRow to
  // open the detail modal instead); the two grids in Explore.tsx don't pass
  // this and keep their existing tap-to-reveal behavior unchanged.
  onClick?: () => void
  // Caller-scoped (e.g. `${rowLabel}-${anime.id}`), not derived from anime.id
  // alone — the same anime can appear in more than one row/grid at once, and
  // framer-motion requires layoutId to be unique across every mounted card.
  layoutId?: string
}

export default function AnimeCard({ anime, onClick, layoutId }: AnimeCardProps) {
  const [showSynopsis, setShowSynopsis] = useState(false)
  const title = animeTitle(anime)
  const poster = anime.coverImage.extraLarge ?? anime.coverImage.large ?? anime.coverImage.medium
  const synopsis = animeSynopsis(anime)

  return (
    <div className="surface-card flex flex-col p-3 hover:-translate-y-1 transition-transform duration-[var(--duration-normal)] ease-[var(--ease-out-expo)]">
      <button
        type="button"
        onClick={onClick ?? (() => setShowSynopsis((v) => !v))}
        className="block w-full text-left bg-transparent border-none p-0 cursor-pointer"
      >
        {poster && (
          <motion.img
            layoutId={layoutId}
            src={poster}
            alt={title}
            loading="lazy"
            className="w-full rounded-[var(--radius-tile)] object-cover aspect-[2/3]"
          />
        )}
        <h3 className="font-display text-sm font-semibold mt-3 leading-snug text-[var(--color-ink)]">
          {title}
        </h3>
      </button>
      {!onClick && showSynopsis && synopsis && (
        <p className="text-xs text-[var(--color-muted)] mt-2 leading-relaxed">{synopsis}</p>
      )}
    </div>
  )
}
