import { useQuery } from '@tanstack/react-query'

import { api, ApiError, queryRetry } from './client'
import { friendlyErrorMessage } from '@/lib/errors'

const JOBS_POLL_MS = 4_000
const JOB_DETAIL_POLL_MS = 2_000
const ACTIVE_JOB_STATUSES = new Set(['queued', 'processing'])

export interface WorkerQueueStats {
  active?: number
  maxConcurrent?: number
  waiting?: number
}

export interface WorkerHealthData {
  status?: string
  uptime?: number
  queue?: WorkerQueueStats
  storage?: { usedMb?: number }
  memory?: { rssMb?: number }
}

export type WorkerHealthState =
  | { state: 'healthy'; data: WorkerHealthData }
  | { state: 'unconfigured'; message: string }
  | { state: 'down'; message: string }

export interface WorkerJob {
  id: string
  type: string
  status: string
  createdAt?: number | string | null
  startedAt?: number | string | null
  finishedAt?: number | string | null
  error?: string | null
  logs?: string[]
  result?: Record<string, unknown> | null
}

export interface WorkerJobFilters {
  status: string
  type: string
}

function isUnconfigured(message: string): boolean {
  return /WORKER_(URL|SECRET)/i.test(message)
}

async function fetchHealth(signal?: AbortSignal): Promise<WorkerHealthState> {
  try {
    const data = await api.get<WorkerHealthData>('/api/worker/health', { signal })
    if (data.status === 'online') return { state: 'healthy', data }
    return {
      state: 'down',
      message: data.status ? `Worker reported "${data.status}"` : 'Worker did not report a status',
    }
  } catch (error) {
    const message = friendlyErrorMessage(error, 'Unknown error')
    if (error instanceof ApiError && isUnconfigured(message)) {
      return { state: 'unconfigured', message }
    }
    return { state: 'down', message }
  }
}

export function useWorkerHealth() {
  return useQuery({
    queryKey: ['worker', 'health'],
    queryFn: ({ signal }) => fetchHealth(signal),
    retry: false,
    refetchInterval: (query) =>
      query.state.data?.state === 'unconfigured' ? false : JOBS_POLL_MS,
  })
}

export function jobsQueryString(filters: WorkerJobFilters): string {
  const params = new URLSearchParams()
  if (filters.status) params.set('status', filters.status)
  if (filters.type) params.set('type', filters.type)
  const qs = params.toString()
  return qs ? `?${qs}` : ''
}

export function useWorkerJobs(filters: WorkerJobFilters, enabled = true) {
  return useQuery({
    queryKey: ['worker', 'jobs', 'list', filters],
    queryFn: ({ signal }) =>
      api.get<{ jobs?: WorkerJob[] }>(`/api/worker/jobs${jobsQueryString(filters)}`, { signal }),
    enabled,
    refetchInterval: enabled ? JOBS_POLL_MS : false,
    retry: queryRetry,
  })
}

export function useWorkerJob(jobId: string | null) {
  return useQuery({
    queryKey: ['worker', 'jobs', 'detail', jobId],
    queryFn: ({ signal }) =>
      api.get<{ job: WorkerJob }>(`/api/worker/jobs/${encodeURIComponent(jobId ?? '')}`, {
        signal,
      }),
    enabled: jobId !== null,
    staleTime: 2_000,
    refetchInterval: (query) => {
      const status = query.state.data?.job?.status
      if (!status) return false
      return ACTIVE_JOB_STATUSES.has(status) ? JOB_DETAIL_POLL_MS : false
    },
  })
}

export async function cancelWorkerJob(jobId: string) {
  return api.post(`/api/worker/jobs/${encodeURIComponent(jobId)}/cancel`)
}

export async function deleteWorkerJob(jobId: string) {
  return api.delete(`/api/worker/jobs/${encodeURIComponent(jobId)}`)
}

export async function clearWorkerJobs() {
  return api.delete<{ deleted?: number }>('/api/worker/jobs')
}
