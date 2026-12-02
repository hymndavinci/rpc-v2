import { useQuery } from '@tanstack/react-query'

import { api, ApiError, createQueryRetry, readCsrfToken } from './client'

export const STREAM_POLL_ACTIVE_MS = 3_000
export const STREAM_POLL_HIDDEN_MS = 8_000

export const streamKeys = {
  status: (accountIndex: number | null) => ['stream', 'status', accountIndex] as const,
  guilds: (accountIndex: number | null) => ['stream', 'guilds', accountIndex] as const,
  channels: (accountIndex: number | null, guildId: string) =>
    ['stream', 'channels', accountIndex, guildId] as const,
  videos: ['stream', 'videos'] as const,
}

export interface StreamVideoItem {
  filename: string
  name: string
  path: string
  size: number
  uploadedAt: string
  isDefault: boolean
}

export interface StreamVideosResponse {
  maxUploadMb: number
  videos: StreamVideoItem[]
}

export type StreamRunStatus = 'idle' | 'connecting' | 'streaming' | 'reconnecting' | 'error'
export type StreamType = 'go-live' | 'camera'

export interface StreamPreset {
  id: string
  label: string
  width: number
  height: number
  fps: number
  bitrate: number
  bitrateMax: number
}

export interface StreamConfig {
  guildId: string
  channelId: string
  preset: string
  streamType: StreamType
  color: string
  customInput: string
  autoReconnect: boolean
  autoStart: boolean
  totalStreamMs: number
  lastStartedAt: number | null
}

export type StreamConfigPatch = Partial<
  Pick<
    StreamConfig,
    | 'guildId'
    | 'channelId'
    | 'preset'
    | 'streamType'
    | 'color'
    | 'customInput'
    | 'autoReconnect'
    | 'autoStart'
  >
>

export interface StreamStatusData {
  status: StreamRunStatus
  isRunning: boolean
  guildId: string
  channelId: string
  guildName: string
  channelName: string
  startedAt: number | null
  sessionElapsedMs: number
  totalStreamMs: number
  reconnectCount: number
  lastError: string | null
  ffmpegAvailable: boolean
  ffmpegPath: string | null
  config: StreamConfig
  presets: StreamPreset[]
  logs: string[]
}

export interface StreamGuildOption {
  id: string
  name: string
  iconUrl: string | null
}

export interface StreamChannelOption {
  id: string
  name: string
  type: string | number
}

export const DEFAULT_STREAM_PRESETS: StreamPreset[] = [
  {
    id: 'ultra-light',
    label: 'Ultra-Light (320×180 · 2 FPS · ~40 kbps)',
    width: 320,
    height: 180,
    fps: 2,
    bitrate: 40,
    bitrateMax: 60,
  },
  {
    id: 'low',
    label: 'Low (480×270 · 5 FPS · ~100 kbps)',
    width: 480,
    height: 270,
    fps: 5,
    bitrate: 100,
    bitrateMax: 150,
  },
  {
    id: 'standard',
    label: 'Standard (640×360 · 15 FPS · ~350 kbps)',
    width: 640,
    height: 360,
    fps: 15,
    bitrate: 350,
    bitrateMax: 500,
  },
]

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

function optionalNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null
}

function asStringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

function normalizeRunStatus(value: unknown): StreamRunStatus {
  if (
    value === 'idle' ||
    value === 'connecting' ||
    value === 'streaming' ||
    value === 'reconnecting' ||
    value === 'error'
  ) {
    return value
  }
  return 'idle'
}

function normalizeStreamType(value: unknown): StreamType {
  return value === 'camera' ? 'camera' : 'go-live'
}

function normalizePreset(raw: unknown): StreamPreset | null {
  const rec = asRecord(raw)
  const id = asString(rec.id).trim()
  if (id === '') return null
  return {
    id,
    label: asString(rec.label, id),
    width: asNumber(rec.width, 320),
    height: asNumber(rec.height, 180),
    fps: asNumber(rec.fps, 2),
    bitrate: asNumber(rec.bitrate, 40),
    bitrateMax: asNumber(rec.bitrateMax, 60),
  }
}

function normalizeConfig(raw: unknown): StreamConfig {
  const rec = asRecord(raw)
  return {
    guildId: asString(rec.guildId),
    channelId: asString(rec.channelId),
    preset: asString(rec.preset, 'ultra-light') || 'ultra-light',
    streamType: normalizeStreamType(rec.streamType),
    color: asString(rec.color, '0x11111b') || '0x11111b',
    customInput: asString(rec.customInput),
    autoReconnect: rec.autoReconnect !== false,
    autoStart: rec.autoStart === true,
    totalStreamMs: Math.max(0, asNumber(rec.totalStreamMs, 0)),
    lastStartedAt: optionalNumber(rec.lastStartedAt),
  }
}

export function normalizeStreamStatus(raw: unknown): StreamStatusData {
  const rec = asRecord(raw)
  const parsedPresets = Array.isArray(rec.presets)
    ? rec.presets.map(normalizePreset).filter((item): item is StreamPreset => item !== null)
    : []

  const status = normalizeRunStatus(rec.status)
  const isRunning =
    typeof rec.isRunning === 'boolean'
      ? rec.isRunning
      : status === 'connecting' || status === 'streaming' || status === 'reconnecting'

  return {
    status,
    isRunning,
    guildId: asString(rec.guildId),
    channelId: asString(rec.channelId),
    guildName: asString(rec.guildName),
    channelName: asString(rec.channelName),
    startedAt: optionalNumber(rec.startedAt),
    sessionElapsedMs: Math.max(0, asNumber(rec.sessionElapsedMs, 0)),
    totalStreamMs: Math.max(0, asNumber(rec.totalStreamMs, 0)),
    reconnectCount: Math.max(0, asNumber(rec.reconnectCount, 0)),
    lastError: optionalString(rec.lastError),
    ffmpegAvailable: rec.ffmpegAvailable !== false,
    ffmpegPath: optionalString(rec.ffmpegPath),
    config: normalizeConfig(rec.config),
    presets: parsedPresets.length > 0 ? parsedPresets : DEFAULT_STREAM_PRESETS,
    logs: asStringList(rec.logs),
  }
}

function normalizeGuild(raw: unknown): StreamGuildOption | null {
  const rec = asRecord(raw)
  const id = asString(rec.id).trim()
  if (id === '') return null
  return {
    id,
    name: asString(rec.name, id),
    iconUrl: optionalString(rec.iconUrl),
  }
}

function normalizeChannel(raw: unknown): StreamChannelOption | null {
  const rec = asRecord(raw)
  const id = asString(rec.id).trim()
  if (id === '') return null
  return {
    id,
    name: asString(rec.name, id),
    type: typeof rec.type === 'number' || typeof rec.type === 'string' ? rec.type : 'GUILD_VOICE',
  }
}

export async function fetchStreamStatus(): Promise<StreamStatusData> {
  return normalizeStreamStatus(await api.get<unknown>('/api/stream/status'))
}

const DISCORD_SNOWFLAKE_RE = /^\d{15,22}$/

export function useStreamStatus(pollHidden: boolean, accountIndex: number | null) {
  return useQuery({
    queryKey: streamKeys.status(accountIndex),
    queryFn: fetchStreamStatus,
    refetchInterval: (query) => {
      if (pollHidden && query.state.data?.status === 'idle') return false
      return pollHidden ? STREAM_POLL_HIDDEN_MS : STREAM_POLL_ACTIVE_MS
    },
    refetchIntervalInBackground: true,
    retry: createQueryRetry(1),
  })
}

export async function fetchStreamGuilds(): Promise<StreamGuildOption[]> {
  const rec = asRecord(await api.get<unknown>('/api/stream/guilds'))
  const list = Array.isArray(rec.guilds) ? rec.guilds : []
  return list.map(normalizeGuild).filter((item): item is StreamGuildOption => item !== null)
}

export function useStreamGuilds(accountIndex: number | null) {
  return useQuery({
    queryKey: streamKeys.guilds(accountIndex),
    queryFn: fetchStreamGuilds,
    staleTime: 30_000,
    retry: createQueryRetry(1),
  })
}

export async function fetchStreamChannels(guildId: string): Promise<StreamChannelOption[]> {
  const rec = asRecord(
    await api.get<unknown>(`/api/stream/channels/${encodeURIComponent(guildId)}`),
  )
  const list = Array.isArray(rec.channels) ? rec.channels : []
  return list.map(normalizeChannel).filter((item): item is StreamChannelOption => item !== null)
}

export function useStreamChannels(accountIndex: number | null, guildId: string) {
  const trimmed = guildId.trim()
  return useQuery({
    queryKey: streamKeys.channels(accountIndex, trimmed),
    queryFn: () => fetchStreamChannels(trimmed),
    enabled: DISCORD_SNOWFLAKE_RE.test(trimmed),
    staleTime: 15_000,
    retry: createQueryRetry(1),
  })
}

export async function saveStreamConfig(config: StreamConfigPatch): Promise<StreamStatusData> {
  return normalizeStreamStatus(await api.post<unknown>('/api/stream/config', config))
}

export async function startStream(overrides?: StreamConfigPatch): Promise<StreamStatusData> {
  return normalizeStreamStatus(await api.post<unknown>('/api/stream/start', overrides ?? {}))
}

export async function stopStream(): Promise<StreamStatusData> {
  return normalizeStreamStatus(await api.post<unknown>('/api/stream/stop'))
}

export async function clearStreamLogs(): Promise<void> {
  await api.post('/api/stream/clear-logs')
}

export async function resetStreamStats(): Promise<StreamStatusData> {
  return normalizeStreamStatus(await api.post<unknown>('/api/stream/reset-stats'))
}

function normalizeVideo(raw: unknown): StreamVideoItem | null {
  const rec = asRecord(raw)
  const filename = asString(rec.filename).trim()
  const filePath = asString(rec.path).trim()
  if (filename === '' || filePath === '') return null
  return {
    filename,
    name: asString(rec.name, filename),
    path: filePath,
    size: Math.max(0, asNumber(rec.size)),
    uploadedAt: asString(rec.uploadedAt),
    isDefault: rec.isDefault === true,
  }
}

export async function fetchStreamVideos(): Promise<StreamVideosResponse> {
  const rec = asRecord(await api.get<unknown>('/api/stream/videos'))
  const list = Array.isArray(rec.videos) ? rec.videos : []
  return {
    maxUploadMb: Math.max(5, asNumber(rec.maxUploadMb, 100)),
    videos: list.map(normalizeVideo).filter((item): item is StreamVideoItem => item !== null),
  }
}

export function useStreamVideos() {
  return useQuery({
    queryKey: streamKeys.videos,
    queryFn: fetchStreamVideos,
    staleTime: 15_000,
    retry: createQueryRetry(1),
  })
}

export function uploadStreamVideo(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<{ video: StreamVideoItem; videos: StreamVideoItem[] }> {
  return new Promise((resolve, reject) => {
    const formData = new FormData()
    formData.append('video', file)

    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/stream/upload-video', true)
    xhr.withCredentials = true
    xhr.setRequestHeader('Accept', 'application/json')
    const csrf = readCsrfToken()
    if (csrf) xhr.setRequestHeader('x-csrf-token', csrf)

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && onProgress) {
        onProgress(Math.min(100, Math.round((ev.loaded / ev.total) * 100)))
      }
    }

    xhr.onerror = () => reject(new Error('Network error while uploading video.'))
    xhr.onload = () => {
      let body: Record<string, unknown> = {}
      try {
        body = asRecord(JSON.parse(xhr.responseText || '{}'))
      } catch {
        body = {}
      }
      if (xhr.status >= 200 && xhr.status < 300 && body.success !== false) {
        const video = normalizeVideo(body.video)
        const videos = Array.isArray(body.videos)
          ? body.videos.map(normalizeVideo).filter((item): item is StreamVideoItem => item !== null)
          : []
        if (!video) {
          reject(new ApiError(xhr.status || 500, 'Server returned invalid upload metadata.'))
          return
        }
        resolve({ video, videos })
        return
      }
      const message =
        asString(body.error) ||
        asString(body.message) ||
        `Upload failed with status ${xhr.status}`
      reject(new ApiError(xhr.status, message))
    }

    xhr.send(formData)
  })
}

export async function deleteStreamVideo(filename: string): Promise<StreamVideoItem[]> {
  const rec = asRecord(
    await api.delete<unknown>(`/api/stream/videos/${encodeURIComponent(filename)}`),
  )
  const list = Array.isArray(rec.videos) ? rec.videos : []
  return list.map(normalizeVideo).filter((item): item is StreamVideoItem => item !== null)
}
