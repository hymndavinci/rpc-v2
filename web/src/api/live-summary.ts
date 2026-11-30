import { useQuery } from '@tanstack/react-query'

import { api, createQueryRetry } from './client'

export const LIVE_SUMMARY_POLL_ACTIVE_MS = 5_000
export const LIVE_SUMMARY_POLL_HIDDEN_MS = 15_000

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

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function normalizeLiveSummary(raw: unknown): LiveSummary {
  const root = asRecord(raw)
  const stream = asRecord(root.stream)
  const afk = asRecord(root.afk)
  const music = asRecord(root.music)
  const quest = asRecord(root.quest)
  const worker = asRecord(root.worker)

  const activeGuildId =
    typeof music.activeGuildId === 'string' && music.activeGuildId.trim() !== ''
      ? music.activeGuildId
      : null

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

export async function fetchLiveSummary(): Promise<LiveSummary> {
  return normalizeLiveSummary(await api.get<unknown>('/api/live-summary'))
}

export function useLiveSummary(hidden: boolean, accountIndex: number | null) {
  return useQuery({
    queryKey: liveSummaryQueryKey(accountIndex),
    queryFn: fetchLiveSummary,
    refetchInterval: hidden ? LIVE_SUMMARY_POLL_HIDDEN_MS : LIVE_SUMMARY_POLL_ACTIVE_MS,
    refetchIntervalInBackground: true,
    staleTime: 4_000,
    retry: createQueryRetry(1),
  })
}
