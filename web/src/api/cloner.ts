import { useQuery } from '@tanstack/react-query'

import { useDocumentHidden } from '@/hooks/use-document-hidden'
import { api, createQueryRetry } from './client'

export function clonerStatusQueryKey(accountIndex: number | null) {
  return ['cloner', 'status', accountIndex] as const
}

export function clonerGuildsQueryKey(accountIndex: number | null) {
  return ['discord-guilds', accountIndex] as const
}

export interface ClonerGuildOption {
  id: string
  name: string
  icon?: string
}

const POLL_RUNNING_MS = 2_000
const POLL_IDLE_MS = 10_000

export interface ClonerGuildInfo {
  id: string
  name: string
  icon?: string
  isAdmin: boolean
  isOwner: boolean
}

export interface ClonerCounts {
  roles: number
  channels: number
  emojis: number
}

export interface DryRunSide {
  id: string
  name: string
  rolesCount: number
  channelsCount: number
  emojisCount: number
}

export interface DryRunResult {
  source: DryRunSide
  target: DryRunSide
  willDelete: ClonerCounts
  willClone: ClonerCounts
}

/** Option keys accepted by cloner/ServerCloner.js. */
export interface ClonerOptions {
  deleteChannels: boolean
  deleteRoles: boolean
  deleteEmojis: boolean
  cloneChannels: boolean
  cloneRoles: boolean
  cloneEmojis: boolean
  updateInfo: boolean
}

export interface ClonerStats {
  rolesCreated?: number
  categoriesCreated?: number
  channelsCreated?: number
  emojisCreated?: number
  failed?: number
}

export interface ClonerStatusData {
  isRunning: boolean
  logs: string[]
  stats: ClonerStats | null
}

/** Defaults: channel/role deletion & cloning on, emoji deletion/cloning and server info off. */
export function defaultClonerOptions(): ClonerOptions {
  return {
    deleteChannels: true,
    deleteRoles: true,
    deleteEmojis: false,
    cloneChannels: true,
    cloneRoles: true,
    cloneEmojis: false,
    updateInfo: false,
  }
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : fallback
}

function asCount(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : 0
}

function normalizeGuildInfo(raw: unknown, fallbackId: string): ClonerGuildInfo {
  const body = asRecord(raw)
  return {
    id: asString(body.id, fallbackId),
    name: asString(body.name, fallbackId),
    icon: asString(body.icon) || undefined,
    isAdmin: body.isAdmin === true || body.isOwner === true,
    isOwner: body.isOwner === true,
  }
}

/** GET /api/discord/guilds — cached servers for the active account. */
export async function fetchDiscordGuilds(): Promise<ClonerGuildOption[]> {
  const raw = await api.get<unknown>('/api/discord/guilds')
  if (!Array.isArray(raw)) return []
  return raw
    .map((item): ClonerGuildOption => {
      const body = asRecord(item)
      return {
        id: asString(body.id),
        name: asString(body.name, 'Unknown server'),
        icon: asString(body.icon) || undefined,
      }
    })
    .filter((guild) => guild.id !== '')
}

export function useDiscordGuilds(accountIndex: number | null) {
  return useQuery({
    queryKey: clonerGuildsQueryKey(accountIndex),
    queryFn: fetchDiscordGuilds,
    staleTime: 60_000,
    retry: createQueryRetry(1),
  })
}

/** POST /api/cloner/fetch — resolves a guild the active account sits in. */
export async function fetchClonerGuild(guildId: string): Promise<ClonerGuildInfo> {
  return normalizeGuildInfo(await api.post('/api/cloner/fetch', { guildId }), guildId)
}

/** POST /api/cloner/dry-run — impact preview without mutations. */
export async function runClonerDryRun(input: {
  sourceId: string
  targetId: string
  options: ClonerOptions
}): Promise<DryRunResult> {
  const raw = asRecord(
    await api.post('/api/cloner/dry-run', {
      sourceId: input.sourceId,
      targetId: input.targetId,
      options: input.options,
    }),
  )
  const side = (key: string): DryRunSide => {
    const body = asRecord(raw[key])
    return {
      id: asString(body.id),
      name: asString(body.name, 'Unknown server'),
      rolesCount: asCount(body.rolesCount),
      channelsCount: asCount(body.channelsCount),
      emojisCount: asCount(body.emojisCount),
    }
  }
  const counts = (key: string): ClonerCounts => {
    const body = asRecord(raw[key])
    return {
      roles: asCount(body.roles),
      channels: asCount(body.channels),
      emojis: asCount(body.emojis),
    }
  }
  return { source: side('source'), target: side('target'), willDelete: counts('willDelete'), willClone: counts('willClone') }
}

/** POST /api/cloner/start — kicks off the background clone process. */
export function startCloner(input: {
  sourceId: string
  targetId: string
  options: ClonerOptions
}) {
  return api.post('/api/cloner/start', input)
}

export function stopCloner() {
  return api.post('/api/cloner/stop')
}

function normalizeStatus(raw: unknown): ClonerStatusData {
  const body = asRecord(raw)
  return {
    isRunning: body.isRunning === true,
    logs: Array.isArray(body.logs)
      ? body.logs.filter((line): line is string => typeof line === 'string')
      : [],
    stats:
      body.stats && typeof body.stats === 'object' ? (body.stats as ClonerStats) : null,
  }
}

/**
 * Polls clone progress every 2 s while a run is (or may just have been)
 * started — including hidden tabs. While idle the poll pauses when hidden.
 */
export function useClonerStatus(forceWatch: boolean, accountIndex: number | null) {
  const hidden = useDocumentHidden()
  return useQuery({
    queryKey: clonerStatusQueryKey(accountIndex),
    queryFn: () => api.get('/api/cloner/status'),
    select: normalizeStatus,
    refetchInterval: (query) => {
      const isRunning =
        (query.state.data as { isRunning?: boolean } | undefined)?.isRunning === true
      if (forceWatch || isRunning) return POLL_RUNNING_MS
      return hidden ? false : POLL_IDLE_MS
    },
    refetchIntervalInBackground: true,
    retry: createQueryRetry(1),
  })
}
