import { api, type ApiRequestOptions } from './client'
import { asCoercedNumber, asRecord, asString, optionalString } from './normalize'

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

function normalizeAutoMsgJobs(raw: unknown): AutoMsgJob[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((item): AutoMsgJob => {
      const body = asRecord(item)
      return {
        channelId: asString(body.channelId),
        channelName: optionalString(body.channelName) ?? undefined,
        guildName: optionalString(body.guildName) ?? undefined,
        message: asString(body.message),
        interval: asCoercedNumber(body.interval),
        unit:
          typeof body.unit === 'string' && INTERVAL_UNITS.includes(body.unit)
            ? (body.unit as IntervalUnit)
            : 'minute',
      }
    })
    .filter((job) => job.channelId !== '')
}

export async function fetchAutoMsgJobs(options?: ApiRequestOptions): Promise<AutoMsgJob[]> {
  return normalizeAutoMsgJobs(await api.get('/api/auto-msg', { signal: options?.signal }))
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
        id: asString(body.id),
        channelId: asString(body.channelId),
        channelName: optionalString(body.channelName) ?? undefined,
        guildName: optionalString(body.guildName) ?? undefined,
        message: asString(body.message),
        timestamp: asString(body.timestamp),
        timezone: typeof body.timezone === 'string' ? body.timezone : undefined,
      }
    })
    .filter((job) => job.id !== '' && job.channelId !== '')
}

export async function fetchTimedMsgJobs(options?: ApiRequestOptions): Promise<TimedMsgJob[]> {
  return normalizeTimedMsgJobs(await api.get('/api/timed-msg', { signal: options?.signal }))
}

/** POST /api/timed-msg — body `{ action: 'add', channelId, message, timestamp, timezone }`. */
export async function addTimedMsgJob(input: Omit<TimedMsgJob, 'id'>): Promise<void> {
  await api.post('/api/timed-msg', { action: 'add', ...input })
}

/** POST /api/timed-msg — body `{ action: 'remove', id }`. */
export async function removeTimedMsgJob(id: string): Promise<void> {
  await api.post('/api/timed-msg', { action: 'remove', id })
}
