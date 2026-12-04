import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useLiveStreamState } from '@/hooks/live-stream-store'
import { api, queryRetry } from './client'
import { SESSION_QUERY_KEY } from './session'

export function latencyQueryKey(accountIndex: number | null) {
  return ['latency', accountIndex] as const
}
export const LOGS_QUERY_KEY = ['logs'] as const
export const UPTIME_QUERY_KEY = ['uptime'] as const

export type PresenceStatus = 'online' | 'idle' | 'dnd' | 'invisible'
export type PresenceDevice = 'desktop' | 'mobile' | 'vr'

export interface LatencyResponse {
  latency: number
  uptime: number
  guilds: number
  commands: number
  status: string
  customStatus: string
  emoji: string
  device?: PresenceDevice
  connected: boolean
}

export interface LogEntry {
  id: string
  user: string
  channel: string
  guild: string
  content: string
  time: string
  link?: string
}

export interface UptimeCheck {
  ts: number
  status: 'up' | 'down'
  ms: number
  code: number
  error?: string
}

interface UptimeMonitorStats {
  uptime: number | null
  avgMs: number | null
  lastStatus: 'up' | 'down' | 'unknown'
}

export interface UptimeMonitor {
  id: string
  name: string
  url: string
  interval: number
  stats: UptimeMonitorStats
}

export function useLatency(accountIndex: number | null) {
  const live = useLiveStreamState() === 'live'
  return useQuery({
    queryKey: latencyQueryKey(accountIndex),
    queryFn: ({ signal }) => api.get<LatencyResponse>('/api/latency', { signal }),
    refetchInterval: live ? false : 5_000,
    retry: queryRetry,
  })
}

export function useLogs() {
  const live = useLiveStreamState() === 'live'
  return useQuery({
    queryKey: LOGS_QUERY_KEY,
    queryFn: ({ signal }) => api.get<LogEntry[]>('/api/logs', { signal }),
    // Live log panel: falls back to 5s polling when SSE is disconnected.
    refetchInterval: live ? false : 5_000,
    retry: queryRetry,
  })
}

export function useUptimeMonitors() {
  return useQuery({
    queryKey: UPTIME_QUERY_KEY,
    queryFn: ({ signal }) => api.get<UptimeMonitor[]>('/api/uptime', { signal }),
    refetchInterval: 30_000,
    retry: queryRetry,
  })
}

interface UpdateStatusInput {
  status: PresenceStatus
  custom_status: string
  emoji: string
  device: PresenceDevice
}

export function useUpdateStatus(accountIndex: number | null) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: UpdateStatusInput) => api.post('/update-status', input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: SESSION_QUERY_KEY })
      void queryClient.invalidateQueries({ queryKey: latencyQueryKey(accountIndex) })
    },
  })
}

interface AddMonitorInput {
  name: string
  url: string
  interval: number
}

export function useAddMonitor() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (input: AddMonitorInput) => api.post('/api/uptime', input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: UPTIME_QUERY_KEY })
    },
  })
}

export function useDeleteMonitor() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) => api.delete(`/api/uptime/${encodeURIComponent(id)}`),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: UPTIME_QUERY_KEY })
    },
  })
}

export function usePingMonitor() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (id: string) =>
      api.post<{ success: true; result: UptimeCheck }>(
        `/api/uptime/${encodeURIComponent(id)}/ping`,
      ),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: UPTIME_QUERY_KEY })
    },
  })
}
