import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from '@heroui/react'

import {
  AFK_LOGS_QUERY_KEY,
  AFK_LOG_POLL_MS,
  afkSettingsQueryKey,
  clearAfkLogs,
  fetchAfk,
  saveAfk,
  type AfkSettings,
} from '@/api/afk'
import { getErrorMessage } from '@/api/commands'
import { useSession } from '@/api/session'

export function useAfkSettings() {
  const { data: session } = useSession()
  const activeAccount = session?.status === 'authenticated' ? session.data.activeAccount : null
  return useQuery({
    queryKey: afkSettingsQueryKey(activeAccount),
    queryFn: fetchAfk,
    select: (data) => data.settings,
  })
}

/** Mention logs refresh every 5s; polling pauses while the tab is hidden. */
export function useAfkLogs(pollPaused: boolean) {
  return useQuery({
    queryKey: AFK_LOGS_QUERY_KEY,
    queryFn: fetchAfk,
    select: (data) => data.logs,
    refetchInterval: pollPaused ? false : AFK_LOG_POLL_MS,
  })
}

function useInvalidateAfk() {
  const queryClient = useQueryClient()
  const { data: session } = useSession()
  const activeAccount = session?.status === 'authenticated' ? session.data.activeAccount : null
  return () => {
    void queryClient.invalidateQueries({ queryKey: afkSettingsQueryKey(activeAccount) })
    void queryClient.invalidateQueries({ queryKey: AFK_LOGS_QUERY_KEY })
    void queryClient.invalidateQueries({ queryKey: ['live-summary'] })
  }
}

export function useSaveAfk() {
  const invalidate = useInvalidateAfk()
  return useMutation({
    mutationFn: (settings: AfkSettings) => saveAfk(settings),
    onSuccess: () => {
      toast.success('AFK settings saved')
      invalidate()
    },
    onError: (error) => toast.danger(getErrorMessage(error, 'Could not save AFK settings.')),
  })
}

export function useClearAfkLogs() {
  const invalidate = useInvalidateAfk()
  return useMutation({
    mutationFn: clearAfkLogs,
    onSuccess: (_data, vars) => {
      toast.success(vars.clearAll ? 'All logs cleared' : 'Log entry removed')
      invalidate()
    },
    onError: (error) => toast.danger(getErrorMessage(error, 'Could not clear logs.')),
  })
}
