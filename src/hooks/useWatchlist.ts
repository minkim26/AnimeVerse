import { useContext } from 'react'
import { WatchlistContext, type WatchlistContextValue } from '../context/watchlistContextValue.ts'

export default function useWatchlist(): WatchlistContextValue {
  const ctx = useContext(WatchlistContext)
  if (!ctx) throw new Error('useWatchlist must be used within a WatchlistProvider')
  return ctx
}
