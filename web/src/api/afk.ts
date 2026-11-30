import { api } from './client'

export function afkSettingsQueryKey(accountIndex: number | null) {
  return ['afk', 'settings', accountIndex] as const
}
export const AFK_LOGS_QUERY_KEY = ['afk', 'logs'] as const

/** Mention-log refresh cadence; polling pauses entirely while hidden. */
export const AFK_LOG_POLL_MS = 5_000

export interface AfkSettings {
  isOn: boolean
  reason: string
  logsEnabled: boolean
}

export interface AfkLog {
  id: string
  user: string
  content: string
  time: string
  guild: string
  channel: string
  link: string
}

export interface AfkResponse {
  settings: AfkSettings
  logs: AfkLog[]
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function normalizeLogs(value: unknown): AfkLog[] {
  if (!Array.isArray(value)) return []
  return value
    .map((item): AfkLog => {
      const rec = asRecord(item)
      return {
        id: asString(rec.id),
        user: asString(rec.user, 'Unknown user'),
        content: asString(rec.content),
        time: asString(rec.time),
        guild: asString(rec.guild, 'Direct Message'),
        channel: asString(rec.channel),
        link: asString(rec.link),
      }
    })
    .filter((log) => log.id !== '')
}

/** GET /api/afk — `{ success, data: { isOn, reason, logsEnabled, ... }, logs }`. */
export async function fetchAfk(): Promise<AfkResponse> {
  const raw = await api.get<unknown>('/api/afk')
  const body = asRecord(raw)
  const data = asRecord(body.data)
  return {
    settings: {
      isOn: data.isOn === true,
      reason: asString(data.reason),
      logsEnabled: data.logsEnabled === true,
    },
    logs: normalizeLogs(body.logs),
  }
}

/** POST /afk/save — legacy path (no `/api` prefix). */
export async function saveAfk(settings: AfkSettings): Promise<void> {
  await api.post('/afk/save', {
    isOn: settings.isOn,
    reason: settings.reason,
    logsEnabled: settings.logsEnabled,
  })
}

/** POST /afk/clear-logs — `{ logId }` for one entry, `{ clearAll: true }` for everything. */
export async function clearAfkLogs(vars: { logId?: string; clearAll?: boolean }): Promise<void> {
  const body: Record<string, unknown> = {}
  if (vars.clearAll) body.clearAll = true
  if (vars.logId) body.logId = vars.logId
  await api.post('/afk/clear-logs', body)
}
