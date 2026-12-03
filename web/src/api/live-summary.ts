import { useQuery } from '@tanstack/react-query'

import { api, createQueryRetry, type ApiRequestOptions } from './client'
import { asNumber, asRecord, asString, optionalString } from './normalize'

export const LIVE_SUMMARY_POLL_ACTIVE_MS = 5_000
export const LIVE_SUMMARY_POLL_IDLE_MS = 15_000
export const LIVE_SUMMARY_POLL_HIDDEN_MS = 30_000

export function liveSummaryQueryKey(accountIndex: number | null) {
  return ['live-summary', accountIndex] as const
}

export interface LiveSummaryStream {
  isRunning: boolean
  status: string
  guildName: string
  channelName: string
  sessionElapsedMs: number
  configured: boolean
}

export interface LiveSummaryAfk {
  isOn: boolean
  reason: string
  logsEnabled: boolean
}

export interface LiveSummaryMusic {
  isPlaying: boolean
  paused: boolean
  isConnectedToVoice: boolean
  title: string
  channelName: string
  activeGuildId: string | null
}

export interface LiveSummaryQuest {
  isRunning: boolean
}

export interface LiveSummaryWorker {
  slim: boolean
}

export interface LiveSummary {
  stream: LiveSummaryStream
  afk: LiveSummaryAfk
  music: LiveSummaryMusic
  quest: LiveSummaryQuest
  worker: LiveSummaryWorker
}

function normalizeLiveSummary(raw: unknown): LiveSummary {
  const root = asRecord(raw)
  const stream = asRecord(root.stream)
  const afk = asRecord(root.afk)
  const music = asRecord(root.music)
  const quest = asRecord(root.quest)
  const worker = asRecord(root.worker)

  const activeGuildId = optionalString(music.activeGuildId)

  return {
    stream: {
      isRunning: stream.isRunning === true,
      status: asString(stream.status, 'idle'),
      guildName: asString(stream.guildName),
      channelName: asString(stream.channelName),
      sessionElapsedMs: Math.max(0, asNumber(stream.sessionElapsedMs, 0)),
      configured: stream.configured === true,
    },
    afk: {
      isOn: afk.isOn === true,
      reason: asString(afk.reason),
      logsEnabled: afk.logsEnabled === true,
    },
    music: {
      isPlaying: music.isPlaying === true,
      paused: music.paused === true,
      isConnectedToVoice: music.isConnectedToVoice === true,
      title: asString(music.title),
      channelName: asString(music.channelName),
      activeGuildId,
    },
    quest: {
      isRunning: quest.isRunning === true,
    },
    worker: {
      slim: worker.slim === true,
    },
  }
}

function isLiveSummaryActive(data: LiveSummary | undefined): boolean {
  if (!data) return false
  return (
    data.stream.isRunning ||
    data.music.isPlaying ||
    data.music.paused ||
    data.music.isConnectedToVoice ||
    data.quest.isRunning
  )
}

export async function fetchLiveSummary(options?: ApiRequestOptions): Promise<LiveSummary> {
  return normalizeLiveSummary(
    await api.get<unknown>('/api/live-summary', { signal: options?.signal }),
  )
}

export function useLiveSummary(hidden: boolean, accountIndex: number | null) {
  return useQuery({
    queryKey: liveSummaryQueryKey(accountIndex),
    queryFn: ({ signal }) => fetchLiveSummary({ signal }),
    refetchInterval: (query) => {
      const active = isLiveSummaryActive(query.state.data)
      if (hidden) return active ? LIVE_SUMMARY_POLL_HIDDEN_MS : false
      return active ? LIVE_SUMMARY_POLL_ACTIVE_MS : LIVE_SUMMARY_POLL_IDLE_MS
    },
    refetchIntervalInBackground: true,
    staleTime: 4_000,
    retry: createQueryRetry(1),
  })
}
