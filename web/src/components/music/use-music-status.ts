import { useQuery } from '@tanstack/react-query'

import {
  fetchMusicStatus,
  MUSIC_POLL_ACTIVE_MS,
  MUSIC_POLL_HIDDEN_MS,
  MUSIC_POLL_IDLE_MS,
  musicKeys,
} from '@/api/music'
import { createQueryRetry } from '@/api/client'

const retryOnce = createQueryRetry(1)

/**
 * Polls the full player status: fast while active, slower while idle,
 * and paused in background tabs when not playing or connected to voice.
 */
export function useMusicStatus(pollHidden: boolean, accountIndex: number | null) {
  return useQuery({
    queryKey: musicKeys.status(accountIndex),
    queryFn: ({ signal }) => fetchMusicStatus({ signal }),
    refetchInterval: (query) => {
      const data = query.state.data
      const active = Boolean(data?.isPlaying || data?.paused || data?.isConnectedToVoice)
      if (pollHidden) return active ? MUSIC_POLL_HIDDEN_MS : false
      return active ? MUSIC_POLL_ACTIVE_MS : MUSIC_POLL_IDLE_MS
    },
    refetchIntervalInBackground: true,
    retry: retryOnce,
  })
}
