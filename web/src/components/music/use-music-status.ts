import { useQuery } from '@tanstack/react-query'

import {
  fetchMusicStatus,
  MUSIC_POLL_ACTIVE_MS,
  MUSIC_POLL_HIDDEN_MS,
  musicKeys,
} from '@/api/music'
import { createQueryRetry } from '@/api/client'

const retryOnce = createQueryRetry(1)

/**
 * Polls the full player status. Mirrors the legacy `musicPollIntervalMs()`:
 * fast while visible, slower while the tab is hidden.
 */
export function useMusicStatus(pollHidden: boolean, accountIndex: number | null) {
  return useQuery({
    queryKey: musicKeys.status(accountIndex),
    queryFn: fetchMusicStatus,
    refetchInterval: pollHidden ? MUSIC_POLL_HIDDEN_MS : MUSIC_POLL_ACTIVE_MS,
    // Keep the (slowed) heartbeat running in background tabs, like before.
    refetchIntervalInBackground: true,
    retry: retryOnce,
  })
}
