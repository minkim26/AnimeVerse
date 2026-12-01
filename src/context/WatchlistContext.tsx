import { useEffect, useState, useCallback, useMemo } from 'react'
import type { ReactNode } from 'react'
import { useAuth0 } from '@auth0/auth0-react'
import { getWatchlist, addToWatchlist, removeFromWatchlist, type WatchlistItem } from '../services/watchlist.ts'
import { WatchlistContext } from './watchlistContextValue.ts'

export function WatchlistProvider({ children }: { children: ReactNode }) {
  const { isAuthenticated } = useAuth0()
  const [items, setItems] = useState<WatchlistItem[]>([])

  useEffect(() => {
    if (!isAuthenticated) return
    let cancelled = false
    getWatchlist()
      .then((list) => {
        if (!cancelled) setItems(list)
      })
      .catch(() => {
        // Best-effort: isSaved just reads false and /watchlist shows empty
        // until a retry (e.g. navigating away and back) succeeds.
      })
    return () => {
      cancelled = true
    }
  }, [isAuthenticated])

  // Derived at read time rather than reset via a synchronous setState in an
  // effect: a logged-out visitor (or one who just logged out) never sees a
  // previous session's list, with no separate reset step to keep in sync.
  const visibleItems = useMemo(() => (isAuthenticated ? items : []), [isAuthenticated, items])

  const isSaved = useCallback(
    (animeId: string) => visibleItems.some((item) => item.animeId === animeId),
    [visibleItems],
  )

  const add = useCallback(async (animeId: string, title?: string, posterUrl?: string) => {
    const item = await addToWatchlist(animeId, title, posterUrl)
    setItems((prev) => [item, ...prev.filter((i) => i.animeId !== animeId)])
  }, [])

  const remove = useCallback(async (animeId: string) => {
    await removeFromWatchlist(animeId)
    setItems((prev) => prev.filter((i) => i.animeId !== animeId))
  }, [])

  return (
    <WatchlistContext.Provider value={{ items: visibleItems, isSaved, add, remove }}>
      {children}
    </WatchlistContext.Provider>
  )
}
