import { useEffect, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import { useAuth0 } from '@auth0/auth0-react'
import Navbar from '../components/Navbar.tsx'
import Footer from '../components/Footer.tsx'
import ShelfRow from '../components/ShelfRow.tsx'
import ShelfSign from '../components/ShelfSign.tsx'
import AnimeDetailModal from '../components/AnimeDetailModal.tsx'
import usePageMeta from '../hooks/usePageMeta.ts'
import { getPreferences } from '../services/preferences.ts'
import type { AniListAnime } from '../services/anilist.ts'

const GENRE_ROWS = ['Action', 'Romance', 'Comedy', 'Slice of Life'] as const

interface Selection {
  anime: AniListAnime
  layoutId: string
}

export default function Home() {
  usePageMeta({
    title: 'Discover Anime Recommendations',
    description:
      'Browse the AnimeVerse shelf — trending, top rated, new arrivals, and genre rows pulled straight from AniList — then swipe to build a taste profile for tailored picks.',
  })
  const { isAuthenticated } = useAuth0()
  const [selection, setSelection] = useState<Selection | null>(null)
  // Starts safe; flips only if a logged-in visitor's saved preference allows
  // adult content, same two-part filter every other page already respects.
  const [showAdultContent, setShowAdultContent] = useState(false)

  useEffect(() => {
    if (!isAuthenticated) return
    let cancelled = false
    getPreferences()
      .then((prefs) => {
        if (!cancelled) setShowAdultContent(prefs.showAdultContent)
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [isAuthenticated])

  function handleSelect(anime: AniListAnime, layoutId: string) {
    setSelection({ anime, layoutId })
  }

  // Keys the whole row stack to the filter value: when the preference loads
  // in after mount, every row remounts fresh onto the new filter instead of
  // showing stale posters from the old one while the new fetch is in flight.
  const rowsKey = showAdultContent ? 'adult' : 'safe'

  return (
    <div className="theme-rental-wall min-h-screen flex flex-col bg-[var(--color-paper)] text-[var(--color-ink)]">
      <Navbar />

      <main className="flex-1 w-full max-w-6xl mx-auto px-0 sm:px-4 py-10 flex flex-col gap-2">
        <ShelfSign heading="AnimeVerse" subline="Swipe your way through the shelf." to="/discover" tilt="-2deg" />

        <div key={rowsKey} className="flex flex-col gap-2">
          <ShelfRow label="Trending Now" sort="Popularity" showAdultContent={showAdultContent} onSelect={handleSelect} />
          <ShelfRow label="Top Rated" sort="Highest Rated" showAdultContent={showAdultContent} onSelect={handleSelect} />

          <ShelfSign
            heading="Not Sure Where to Start?"
            subline="Swipe a few titles and find your next tailored watch."
            to="/discover"
            tilt="1.5deg"
          />

          <ShelfRow label="New Arrivals" sort="Newest" showAdultContent={showAdultContent} onSelect={handleSelect} />
          {GENRE_ROWS.map((genre) => (
            <ShelfRow
              key={genre}
              label={genre}
              sort="Popularity"
              genre={genre}
              showAdultContent={showAdultContent}
              onSelect={handleSelect}
            />
          ))}
        </div>

        <ShelfSign
          heading="Keep What You Find"
          subline="Save any title to your watchlist as you browse."
          to="/watchlist"
          tilt="-1deg"
        />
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
