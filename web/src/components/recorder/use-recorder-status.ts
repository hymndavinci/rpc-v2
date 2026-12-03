import { useQuery } from '@tanstack/react-query'

import {
  fetchRecorderStatus,
  RECORDER_POLL_ACTIVE_MS,
  RECORDER_POLL_HIDDEN_MS,
  RECORDER_POLL_IDLE_MS,
  recorderQueryKey,
} from '@/api/recorder'
import { createQueryRetry } from '@/api/client'
import { useDocumentHidden } from '@/hooks/use-document-hidden'

const retryOnce = createQueryRetry(1)

/**
 * Polls the recorder status: fast while active, slower while idle,
 * and paused in background tabs when idle.
 */
export function useRecorderStatus(accountIndex: number | null) {
  const hidden = useDocumentHidden()
  return useQuery({
    queryKey: recorderQueryKey(accountIndex),
    queryFn: ({ signal }) => fetchRecorderStatus({ signal }),
    refetchInterval: (query) => {
      const data = query.state.data
      const active = Boolean(
        data?.isRecording || data?.isPlayingRecording || data?.isConnectedToVoice,
      )
      if (hidden) return active ? RECORDER_POLL_HIDDEN_MS : false
      return active ? RECORDER_POLL_ACTIVE_MS : RECORDER_POLL_IDLE_MS
    },
    refetchIntervalInBackground: true,
    retry: retryOnce,
  })
}
