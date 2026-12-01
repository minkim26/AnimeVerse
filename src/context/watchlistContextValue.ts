import { createContext } from 'react'
import type { WatchlistItem } from '../services/watchlist.ts'

export interface WatchlistContextValue {
  items: WatchlistItem[]
  isSaved: (animeId: string) => boolean
  add: (animeId: string, title?: string, posterUrl?: string) => Promise<void>
  remove: (animeId: string) => Promise<void>
}

export const WatchlistContext = createContext<WatchlistContextValue | null>(null)
