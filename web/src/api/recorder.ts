import { api, type ApiRequestOptions } from './client'
import {
  asNonEmptyStringList,
  asNumber,
  asRecord,
  asString,
  optionalString,
} from './normalize'

export function recorderQueryKey(accountIndex: number | null) {
  return ['recorder', 'status', accountIndex] as const
}

/** Active polling every 3s; slows while idle or hidden. */
export const RECORDER_POLL_ACTIVE_MS = 3_000
export const RECORDER_POLL_IDLE_MS = 12_000
export const RECORDER_POLL_HIDDEN_MS = 10_000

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

export interface VoiceMember {
  id: string
  username: string
  displayName: string
  avatarUrl: string
  isBot: boolean
  isManuallyMuted: boolean
  isMutedByBotFilter: boolean
  isMuted: boolean
  isSpeaking: boolean
}

export interface RecorderStatus {
  isConnectedToVoice: boolean
  isMuted: boolean
  isPlayingRecording: boolean
  isRecording: boolean
  activeGuildId: string | null
  channelId: string | null
  guildName: string
  channelName: string
  guildIcon: string
  /** Milliseconds recorded, computed server-side at poll time. */
  recordingTime: number
  ignoreBots: boolean
  mutedUserIds: string[]
  voiceMembers: VoiceMember[]
  recordings: RecordingMeta[]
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

function normalizeVoiceMember(raw: unknown): VoiceMember {
  const rec = asRecord(raw)
  const isBot = rec.isBot === true
  const isManuallyMuted = rec.isManuallyMuted === true
  const isMutedByBotFilter = rec.isMutedByBotFilter === true
  return {
    id: asString(rec.id),
    username: asString(rec.username),
    displayName: asString(rec.displayName, asString(rec.username, asString(rec.id))),
    avatarUrl: asString(rec.avatarUrl),
    isBot,
    isManuallyMuted,
    isMutedByBotFilter,
    isMuted: rec.isMuted === true || isManuallyMuted || isMutedByBotFilter,
    isSpeaking: rec.isSpeaking === true,
  }
}

function normalizeStatus(raw: unknown): RecorderStatus {
  const rec = asRecord(raw)
  return {
    isConnectedToVoice: rec.isConnectedToVoice === true,
    isMuted: rec.isMuted === true,
    isPlayingRecording: rec.isPlayingRecording === true,
    isRecording: rec.isRecording === true,
    activeGuildId: optionalString(rec.activeGuildId),
    channelId: optionalString(rec.channelId),
    guildName: asString(rec.guildName),
    channelName: asString(rec.channelName),
    guildIcon: asString(rec.guildIcon),
    recordingTime: Math.max(0, asNumber(rec.recordingTime)),
    ignoreBots: typeof rec.ignoreBots === 'boolean' ? rec.ignoreBots : true,
    mutedUserIds: asNonEmptyStringList(rec.mutedUserIds),
    voiceMembers: Array.isArray(rec.voiceMembers)
      ? rec.voiceMembers.map(normalizeVoiceMember).filter((m) => m.id !== '')
      : [],
    recordings: Array.isArray(rec.recordings) ? rec.recordings.map(normalizeRecording) : [],
  }
}

export async function fetchRecorderStatus(
  options?: ApiRequestOptions,
): Promise<RecorderStatus> {
  return normalizeStatus(
    await api.get<unknown>('/api/recorder/status', { signal: options?.signal }),
  )
}

/** GET /api/recorder/download?filename=… — streams the capture as a file
 * download. The browser carries the session cookie, so a plain link works. */
export function downloadRecordingUrl(filename: string): string {
  return `/api/recorder/download?filename=${encodeURIComponent(filename)}`
}

export type RecorderActionPath =
  | 'join'
  | 'leave'
  | 'mute'
  | 'start'
  | 'stop'
  | 'play'
  | 'stopplay'
  | 'delete'
  | 'filter'

/** POST /api/recorder/{path} — all actions take flat JSON bodies. */
export function recorderAction(path: RecorderActionPath, body: Record<string, unknown>) {
  return api.post(`/api/recorder/${path}`, body)
}
