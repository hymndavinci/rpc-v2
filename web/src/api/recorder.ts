import { api } from './client'

export function recorderQueryKey(accountIndex: number | null) {
  return ['recorder', 'status', accountIndex] as const
}

/** Active polling every 3s; slows to 8s while the tab is hidden. */
export const RECORDER_POLL_ACTIVE_MS = 3_000
export const RECORDER_POLL_HIDDEN_MS = 8_000

export interface RecordingMeta {
  number: number
  filename: string
  channel: string
  guild: string
  startedAt: string
  duration: number
  fileSize: number
  startedBy?: string
  guildId?: string
  sessionId?: string
}

export interface RecorderStatus {
  isConnectedToVoice: boolean
  isPlayingRecording: boolean
  isRecording: boolean
  activeGuildId: string | null
  channelId: string | null
  guildName: string
  channelName: string
  guildIcon: string
  /** Milliseconds recorded, computed server-side at poll time. */
  recordingTime: number
  recordings: RecordingMeta[]
}

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function optionalString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function normalizeRecording(raw: unknown): RecordingMeta {
  const rec = asRecord(raw)
  return {
    number: asNumber(rec.number),
    filename: asString(rec.filename),
    channel: asString(rec.channel, 'Unknown channel'),
    guild: asString(rec.guild, 'Unknown server'),
    startedAt: asString(rec.startedAt),
    duration: asNumber(rec.duration),
    fileSize: asNumber(rec.fileSize),
    startedBy: optionalString(rec.startedBy) ?? undefined,
    guildId: optionalString(rec.guildId) ?? undefined,
    sessionId: optionalString(rec.sessionId) ?? undefined,
  }
}

function normalizeStatus(raw: unknown): RecorderStatus {
  const rec = asRecord(raw)
  return {
    isConnectedToVoice: rec.isConnectedToVoice === true,
    isPlayingRecording: rec.isPlayingRecording === true,
    isRecording: rec.isRecording === true,
    activeGuildId: optionalString(rec.activeGuildId),
    channelId: optionalString(rec.channelId),
    guildName: asString(rec.guildName),
    channelName: asString(rec.channelName),
    guildIcon: asString(rec.guildIcon),
    recordingTime: Math.max(0, asNumber(rec.recordingTime)),
    recordings: Array.isArray(rec.recordings) ? rec.recordings.map(normalizeRecording) : [],
  }
}

export async function fetchRecorderStatus(): Promise<RecorderStatus> {
  return normalizeStatus(await api.get<unknown>('/api/recorder/status'))
}

/** GET /api/recorder/download?filename=… — streams the capture as a file
 * download. The browser carries the session cookie, so a plain link works. */
export function downloadRecordingUrl(filename: string): string {
  return `/api/recorder/download?filename=${encodeURIComponent(filename)}`
}

export type RecorderActionPath =
  | 'join'
  | 'leave'
  | 'start'
  | 'stop'
  | 'play'
  | 'stopplay'
  | 'delete'

/** POST /api/recorder/{path} — all actions take flat JSON bodies. */
export function recorderAction(path: RecorderActionPath, body: Record<string, unknown>) {
  return api.post(`/api/recorder/${path}`, body)
}
