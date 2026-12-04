import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useLiveStreamState } from '@/hooks/live-stream-store'
import { ACCOUNTS_OVERVIEW_QUERY_KEY } from './accounts-alerts'
import { api, queryRetry, type ApiRequestOptions } from './client'
import {
  asBoolean,
  asNonEmptyStringList,
  asNumber,
  asRecord,
  asString,
  optionalString,
} from './normalize'

export function sniperQueryKey(accountIndex: number | null) {
  return ['sniper', accountIndex] as const
}

export interface SniperConfig {
  enabled: boolean
  trackDeletes: boolean
  trackEdits: boolean
  trackGhostPings: boolean
  trackDms: boolean
  trackGuilds: boolean
  ignoreBots: boolean
  ignoreSelf: boolean
  guildIds: string[]
  channelIds: string[]
  maxLogs: number
  webhookEnabled: boolean
  useDefaultWebhook: boolean
  /** Read-only: a custom webhook is saved server-side (the raw URL is never returned). */
  hasCustomWebhook: boolean
  /** Read-only: masked preview such as `https://discord.com/api/webhooks/123/...`. */
  webhookPreview: string
  /** Read-only: the server `.env` has a usable default `WEBHOOK`. */
  hasDefaultWebhook: boolean
}

/** Writable subset of the config. `webhookUrl: ''` removes the saved webhook; omit to keep it. */
export type SniperConfigPatch = Partial<
  Omit<SniperConfig, 'hasCustomWebhook' | 'webhookPreview' | 'hasDefaultWebhook'>
> & { webhookUrl?: string }

export interface SnipeAttachment {
  name: string
  url: string
}

export interface SnipeEntry {
  id: string
  kind: 'delete' | 'edit' | 'ghost_ping'
  messageId: string
  authorId: string
  author: string
  authorAvatar: string | null
  channelId: string
  channel: string
  guildId: string | null
  guild: string
  isDm: boolean
  content: string
  beforeContent?: string
  afterContent?: string
  attachments: SnipeAttachment[]
  createdAt: string
  capturedAt: string
  link?: string
}

export interface SnipeStats {
  total: number
  deletes: number
  edits: number
  ghostPings: number
  cachedMessages: number
}

export interface SniperGuildOption {
  id: string
  name: string
}

export interface SniperResponse {
  success: true
  config: SniperConfig
  logs: SnipeEntry[]
  stats: SnipeStats
  guilds: SniperGuildOption[]
}

export function normalizeSniperConfig(raw: unknown): SniperConfig {
  const r = asRecord(raw)
  const rawMax = Math.round(asNumber(r.maxLogs, 100))
  return {
    enabled: asBoolean(r.enabled, false),
    trackDeletes: asBoolean(r.trackDeletes, true),
    trackEdits: asBoolean(r.trackEdits, true),
    trackGhostPings: asBoolean(r.trackGhostPings, true),
    trackDms: asBoolean(r.trackDms, true),
    trackGuilds: asBoolean(r.trackGuilds, true),
    ignoreBots: asBoolean(r.ignoreBots, true),
    ignoreSelf: asBoolean(r.ignoreSelf, true),
    guildIds: asNonEmptyStringList(r.guildIds),
    channelIds: asNonEmptyStringList(r.channelIds),
    maxLogs: Math.min(250, Math.max(20, rawMax)),
    webhookEnabled: asBoolean(r.webhookEnabled, false),
    useDefaultWebhook: asBoolean(r.useDefaultWebhook, false),
    hasCustomWebhook: asBoolean(r.hasCustomWebhook, false),
    webhookPreview: asString(r.webhookPreview),
    hasDefaultWebhook: asBoolean(r.hasDefaultWebhook, false),
  }
}

function normalizeAttachments(raw: unknown): SnipeAttachment[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((item): SnipeAttachment | null => {
      if (!item || typeof item !== 'object') return null
      const r = asRecord(item)
      const url = optionalString(r.url)
      if (!url) return null
      return {
        name: asString(r.name, 'attachment'),
        url,
      }
    })
    .filter((item): item is SnipeAttachment => item !== null)
}

function normalizeSnipeEntry(raw: unknown): SnipeEntry | null {
  if (!raw || typeof raw !== 'object') return null
  const r = asRecord(raw)
  const id = optionalString(r.id)
  if (!id) return null
  const rawKind = asString(r.kind, 'delete')
  const kind: SnipeEntry['kind'] =
    rawKind === 'edit' || rawKind === 'ghost_ping' ? rawKind : 'delete'

  return {
    id,
    kind,
    messageId: asString(r.messageId),
    authorId: asString(r.authorId),
    author: asString(r.author, 'Unknown user'),
    authorAvatar: optionalString(r.authorAvatar),
    channelId: asString(r.channelId),
    channel: asString(r.channel, 'unknown'),
    guildId: optionalString(r.guildId),
    guild: asString(r.guild, r.isDm === true ? 'Direct Message' : 'Unknown server'),
    isDm: asBoolean(r.isDm, false),
    content: asString(r.content),
    beforeContent: typeof r.beforeContent === 'string' ? r.beforeContent : undefined,
    afterContent: typeof r.afterContent === 'string' ? r.afterContent : undefined,
    attachments: normalizeAttachments(r.attachments),
    createdAt: asString(r.createdAt),
    capturedAt: asString(r.capturedAt),
    link: optionalString(r.link) ?? undefined,
  }
}

export function normalizeSnipeLogs(raw: unknown): SnipeEntry[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((entry) => normalizeSnipeEntry(entry))
    .filter((entry): entry is SnipeEntry => entry !== null)
}

export function normalizeSnipeStats(raw: unknown): SnipeStats {
  const r = asRecord(raw)
  return {
    total: Math.max(0, asNumber(r.total, 0)),
    deletes: Math.max(0, asNumber(r.deletes, 0)),
    edits: Math.max(0, asNumber(r.edits, 0)),
    ghostPings: Math.max(0, asNumber(r.ghostPings, 0)),
    cachedMessages: Math.max(0, asNumber(r.cachedMessages, 0)),
  }
}

function normalizeGuilds(raw: unknown): SniperGuildOption[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((item): SniperGuildOption | null => {
      if (!item || typeof item !== 'object') return null
      const r = asRecord(item)
      const id = optionalString(r.id)
      if (!id) return null
      return {
        id,
        name: asString(r.name, id),
      }
    })
    .filter((item): item is SniperGuildOption => item !== null)
    .sort((a, b) => a.name.localeCompare(b.name))
}

function normalizeSniperResponse(raw: unknown): SniperResponse {
  const root = asRecord(raw)
  return {
    success: true,
    config: normalizeSniperConfig(root.config),
    logs: normalizeSnipeLogs(root.logs),
    stats: normalizeSnipeStats(root.stats),
    guilds: normalizeGuilds(root.guilds),
  }
}

async function fetchSniper(options?: ApiRequestOptions): Promise<SniperResponse> {
  const raw = await api.get<unknown>('/api/sniper', { signal: options?.signal })
  return normalizeSniperResponse(raw)
}

export function useSniper(accountIndex: number | null) {
  const live = useLiveStreamState() === 'live'
  return useQuery({
    queryKey: sniperQueryKey(accountIndex),
    queryFn: ({ signal }) => fetchSniper({ signal }),
    refetchInterval: live ? false : 10_000,
    retry: queryRetry,
  })
}

export function useSaveSniperConfig(accountIndex: number | null) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (patch: SniperConfigPatch) => {
      const raw = await api.post<unknown>('/api/sniper/config', patch)
      const r = asRecord(raw)
      return {
        config: normalizeSniperConfig(r.config),
        stats: normalizeSnipeStats(r.stats),
      }
    },
    onSuccess: ({ config, stats }) => {
      queryClient.setQueryData<SniperResponse>(sniperQueryKey(accountIndex), (prev) =>
        prev ? { ...prev, config, stats } : prev,
      )
      void queryClient.invalidateQueries({ queryKey: sniperQueryKey(accountIndex) })
      void queryClient.invalidateQueries({ queryKey: ['live-summary'] })
      void queryClient.invalidateQueries({ queryKey: ACCOUNTS_OVERVIEW_QUERY_KEY })
    },
  })
}

export function useTestSniperWebhook(accountIndex: number | null) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      const raw = await api.post<unknown>('/api/sniper/webhook/test')
      const r = asRecord(raw)
      return {
        delivered: r.delivered === true,
        message: asString(r.message),
        config: normalizeSniperConfig(r.config),
      }
    },
    onSuccess: ({ config }) => {
      queryClient.setQueryData<SniperResponse>(sniperQueryKey(accountIndex), (prev) =>
        prev ? { ...prev, config } : prev,
      )
    },
  })
}

export function useClearSnipeLogs(accountIndex: number | null) {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: { clearAll?: boolean; id?: string }) => {
      const raw = await api.post<unknown>('/api/sniper/clear', input)
      const r = asRecord(raw)
      return {
        logs: normalizeSnipeLogs(r.logs),
        stats: normalizeSnipeStats(r.stats),
      }
    },
    onSuccess: ({ logs, stats }) => {
      queryClient.setQueryData<SniperResponse>(sniperQueryKey(accountIndex), (prev) =>
        prev ? { ...prev, logs, stats } : prev,
      )
      void queryClient.invalidateQueries({ queryKey: sniperQueryKey(accountIndex) })
      void queryClient.invalidateQueries({ queryKey: ['live-summary'] })
    },
  })
}
