import { api } from './client'

export function autoMsgQueryKey(accountIndex: number | null) {
  return ['auto-msg', accountIndex] as const
}
export function timedMsgQueryKey(accountIndex: number | null) {
  return ['timed-msg', accountIndex] as const
}

export type IntervalUnit = 'second' | 'minute' | 'hour' | 'day'

export interface AutoMsgJob {
  channelId: string
  /** Enriched by the backend when it can resolve the channel; else absent. */
  channelName?: string
  guildName?: string
  message: string
  interval: number
  unit: IntervalUnit
}

export interface TimedMsgJob {
  id: string
  channelId: string
  /** Enriched by the backend when it can resolve the channel; else absent. */
  channelName?: string
  guildName?: string
  message: string
  /** ISO timestamp stored by the backend. */
  timestamp: string
  timezone?: string
}

const INTERVAL_UNITS: readonly string[] = ['second', 'minute', 'hour', 'day']

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

function normalizeAutoMsgJobs(raw: unknown): AutoMsgJob[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((item): AutoMsgJob => {
      const body = asRecord(item)
      const interval = Number(body.interval)
      return {
        channelId: typeof body.channelId === 'string' ? body.channelId : '',
        channelName:
          typeof body.channelName === 'string' && body.channelName.trim() !== ''
            ? body.channelName
            : undefined,
        guildName:
          typeof body.guildName === 'string' && body.guildName.trim() !== ''
            ? body.guildName
            : undefined,
        message: typeof body.message === 'string' ? body.message : '',
        interval: Number.isFinite(interval) ? interval : 0,
        unit:
          typeof body.unit === 'string' && INTERVAL_UNITS.includes(body.unit)
            ? (body.unit as IntervalUnit)
            : 'minute',
      }
    })
    .filter((job) => job.channelId !== '')
}

export async function fetchAutoMsgJobs(): Promise<AutoMsgJob[]> {
  return normalizeAutoMsgJobs(await api.get('/api/auto-msg'))
}

/** POST /api/auto-msg — body `{ action: 'add', channelId, message, interval, unit }`. */
export async function addAutoMsgJob(job: Omit<AutoMsgJob, never>): Promise<void> {
  await api.post('/api/auto-msg', { action: 'add', ...job })
}

/** POST /api/auto-msg — body `{ action: 'remove', channelId }`. */
export async function removeAutoMsgJob(channelId: string): Promise<void> {
  await api.post('/api/auto-msg', { action: 'remove', channelId })
}

function normalizeTimedMsgJobs(raw: unknown): TimedMsgJob[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((item): TimedMsgJob => {
      const body = asRecord(item)
      return {
        id: typeof body.id === 'string' ? body.id : '',
        channelId: typeof body.channelId === 'string' ? body.channelId : '',
        channelName:
          typeof body.channelName === 'string' && body.channelName.trim() !== ''
            ? body.channelName
            : undefined,
        guildName:
          typeof body.guildName === 'string' && body.guildName.trim() !== ''
            ? body.guildName
            : undefined,
        message: typeof body.message === 'string' ? body.message : '',
        timestamp: typeof body.timestamp === 'string' ? body.timestamp : '',
        timezone: typeof body.timezone === 'string' ? body.timezone : undefined,
      }
    })
    .filter((job) => job.id !== '' && job.channelId !== '')
}

export async function fetchTimedMsgJobs(): Promise<TimedMsgJob[]> {
  return normalizeTimedMsgJobs(await api.get('/api/timed-msg'))
}

/** POST /api/timed-msg — body `{ action: 'add', channelId, message, timestamp, timezone }`. */
export async function addTimedMsgJob(input: Omit<TimedMsgJob, 'id'>): Promise<void> {
  await api.post('/api/timed-msg', { action: 'add', ...input })
}

/** POST /api/timed-msg — body `{ action: 'remove', id }`. */
export async function removeTimedMsgJob(id: string): Promise<void> {
  await api.post('/api/timed-msg', { action: 'remove', id })
}
