import { api, type ApiRequestOptions } from './client'
import {
  asBoolean,
  asNonEmptyStringList,
  asNumber,
  asRecord,
  asString,
  optionalString,
} from './normalize'

export type LoopMode = 'none' | 'track' | 'queue'

export interface TrackInfo {
  title: string
  author: string
  uri: string | null
  cover: string | null
  /** Per-track duration in ms, when the server provides it. */
  duration: number | null
  requester: string | null
}

export interface MusicStatus {
  connected: boolean
  isPlaying: boolean
  /** True while a loaded track is paused (derived when the backend omits it). */
  paused: boolean
  isConnectedToVoice: boolean
  activeGuildId: string | null
  guildName: string
  guildIcon: string | null
  channelName: string
  nowPlaying: TrackInfo | null
  position: number
  duration: number
  volume: number
  loop: LoopMode
  autoplay: boolean
  isMuted: boolean
  isDeafened: boolean
  queue: TrackInfo[]
  queueCount: number
  /** Present only on backends that expose it. */
  history: TrackInfo[] | null
}

export interface GuildOption {
  id: string
  name: string
  iconUrl: string | null
}

export interface ChannelOption {
  id: string
  name: string
}

/** Active polling every 3s; slows while idle or hidden. */
export const MUSIC_POLL_ACTIVE_MS = 3_000
export const MUSIC_POLL_IDLE_MS = 12_000
export const MUSIC_POLL_HIDDEN_MS = 12_000

export const FALLBACK_COVER = 'https://i.imgur.com/2ce2t5e.png'

export const musicKeys = {
  status: (accountIndex: number | null) => ['music', 'status', accountIndex] as const,
  guilds: (accountIndex: number | null) => ['music', 'guilds', accountIndex] as const,
  channels: (accountIndex: number | null, guildId: string) =>
    ['music', 'channels', accountIndex, guildId] as const,
  playlists: (accountIndex: number | null) => ['music', 'playlists', accountIndex] as const,
}

function normalizeTrack(raw: unknown): TrackInfo {
  const rec = asRecord(raw)
  // Queue entries from the backend nest metadata under `info`; the top-level
  // nowPlaying object flattens it and renames `uri` to `url` (music.routes.js).
  const info = asRecord(rec.info)
  const source = Object.keys(info).length > 0 ? info : rec

  return {
    title: asString(source.title, 'Unknown title'),
    author: asString(source.author, 'Unknown artist'),
    uri: optionalString(source.uri) ?? optionalString(source.url),
    cover: optionalString(source.cover) ?? optionalString(source.artworkUrl),
    duration:
      typeof source.length === 'number'
        ? source.length
        : typeof source.duration === 'number'
          ? source.duration
          : null,
    requester: optionalString(source.requester),
  }
}

function normalizeTracks(value: unknown): TrackInfo[] {
  return Array.isArray(value) ? value.map(normalizeTrack) : []
}

function normalizeLoop(value: unknown): LoopMode {
  return value === 'track' || value === 'queue' ? value : 'none'
}

function normalizeStatus(raw: unknown): MusicStatus {
  const rec = asRecord(raw)
  const isPlaying = asBoolean(rec.isPlaying)
  const history = Array.isArray(rec.history) ? normalizeTracks(rec.history) : null
  const hasTrack = rec.nowPlaying !== null && rec.nowPlaying !== undefined

  return {
    connected: asBoolean(rec.connected, true),
    isPlaying,
    // Prefer the backend's explicit flag; otherwise a loaded but silent
    // track is paused, and no track at all is not.
    paused:
      typeof rec.paused === 'boolean' ? rec.paused : !isPlaying && hasTrack,
    isConnectedToVoice: isPlaying || asBoolean(rec.isConnectedToVoice),
    activeGuildId: optionalString(rec.activeGuildId),
    guildName: asString(rec.guildName, 'No guild'),
    guildIcon: optionalString(rec.guildIcon),
    channelName: asString(rec.channelName),
    nowPlaying: rec.nowPlaying === null || rec.nowPlaying === undefined ? null : normalizeTrack(rec.nowPlaying),
    position: Math.max(0, asNumber(rec.position)),
    duration: Math.max(0, asNumber(rec.duration)),
    volume: asNumber(rec.volume, 100),
    loop: normalizeLoop(rec.loop),
    autoplay: asBoolean(rec.autoplay),
    isMuted: asBoolean(rec.isMuted),
    isDeafened: asBoolean(rec.isDeafened),
    queue: normalizeTracks(rec.queue),
    queueCount: asNumber(rec.queueCount, normalizeTracks(rec.queue).length),
    history,
  }
}

export async function fetchMusicStatus(options?: ApiRequestOptions): Promise<MusicStatus> {
  return normalizeStatus(await api.get<unknown>('/api/music/status', { signal: options?.signal }))
}

export async function fetchGuilds(options?: ApiRequestOptions): Promise<GuildOption[]> {
  const raw = await api.get<unknown>('/api/discord/guilds', { signal: options?.signal })
  if (!Array.isArray(raw)) return []
  return raw
    .map((entry): GuildOption => {
      const rec = asRecord(entry)
      return {
        id: asString(rec.id),
        name: asString(rec.name, 'Unnamed server'),
        iconUrl: optionalString(rec.icon),
      }
    })
    .filter((guild) => guild.id !== '')
}

export async function fetchVoiceChannels(
  guildId: string,
  options?: ApiRequestOptions,
): Promise<ChannelOption[]> {
  const raw = await api.get<unknown>(
    `/api/discord/channels/${encodeURIComponent(guildId)}`,
    { signal: options?.signal },
  )
  if (!Array.isArray(raw)) return []
  return raw
    .map((entry): ChannelOption => {
      const rec = asRecord(entry)
      return { id: asString(rec.id), name: asString(rec.name, 'Unnamed channel') }
    })
    .filter((channel) => channel.id !== '')
}

export async function fetchPlaylistNames(options?: ApiRequestOptions): Promise<string[]> {
  const raw = await api.get<unknown>('/api/music/playlists', { signal: options?.signal })
  return asNonEmptyStringList(asRecord(raw).playlists)
}

export function musicAction<T>(path: string, body: Record<string, unknown>) {
  return api.post<T>(`/api/music/${path}`, body)
}
