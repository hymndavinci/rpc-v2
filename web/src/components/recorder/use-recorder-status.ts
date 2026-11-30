import { useQuery } from '@tanstack/react-query'

import {
  fetchRecorderStatus,
  RECORDER_POLL_ACTIVE_MS,
  RECORDER_POLL_HIDDEN_MS,
  recorderQueryKey,
} from '@/api/recorder'
import { createQueryRetry } from '@/api/client'
import { useDocumentHidden } from '@/hooks/use-document-hidden'

const retryOnce = createQueryRetry(1)

/**
 * Polls the recorder status with a dynamic interval: 3s while visible,
 * 8s while the tab is hidden (same behavior as the legacy dashboard).
 */
export function useRecorderStatus(accountIndex: number | null) {
  const hidden = useDocumentHidden()
  return useQuery({
    queryKey: recorderQueryKey(accountIndex),
    queryFn: fetchRecorderStatus,
    refetchInterval: hidden ? RECORDER_POLL_HIDDEN_MS : RECORDER_POLL_ACTIVE_MS,
    refetchIntervalInBackground: true,
    retry: retryOnce,
  })
}
