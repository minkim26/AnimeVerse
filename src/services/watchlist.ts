import { apiRequest } from './api.ts'

export interface WatchlistItem {
  animeId: string
  title?: string
  posterUrl?: string
  addedAt: string
}

export async function getWatchlist(): Promise<WatchlistItem[]> {
  const { watchlist } = await apiRequest<{ watchlist: WatchlistItem[] }>('/watchlist', { auth: true })
  return watchlist
}

export async function addToWatchlist(animeId: string, title?: string, posterUrl?: string): Promise<WatchlistItem> {
  return apiRequest<WatchlistItem>('/watchlist', {
    method: 'POST',
    auth: true,
    body: { animeId, title, posterUrl },
  })
}

export async function removeFromWatchlist(animeId: string): Promise<void> {
  await apiRequest<void>(`/watchlist/${animeId}`, { method: 'DELETE', auth: true })
}
