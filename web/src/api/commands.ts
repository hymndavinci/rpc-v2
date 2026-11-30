import { friendlyErrorMessage } from '@/lib/errors'
import { api } from './client'

export function reactionQueryKey(accountIndex: number | null) {
  return ['reaction', accountIndex] as const
}
export function mirrorQueryKey(accountIndex: number | null) {
  return ['mirror', accountIndex] as const
}
export function allowedUsersQueryKey(accountIndex: number | null) {
  return ['allowed-users', accountIndex] as const
}
export const CLIPBOARD_QUERY_KEY = ['clipboard'] as const

export interface EnrichedGuild {
  id: string
  name: string
  icon?: string
}

export interface EnrichedChannel {
  id: string
  name: string
  guildName: string
  guildIcon?: string
}

export interface ReactionConfig {
  global: boolean
  enabledServers: string[]
  enabledChannels: string[]
  textTriggers: Record<string, string[]>
  userTriggers: Record<string, string[]>
  enrichedServers: EnrichedGuild[]
  enrichedChannels: EnrichedChannel[]
}

export type EntityKind = 'guild' | 'channel' | 'user' | 'mixed'

export interface EntityMatch {
  id: string
  label: string
  detail?: string
  iconUrl?: string
}

export interface MirrorRule {
  sourceId: string
  targetId: string
  mode: string
  startTime?: string
  sourceName?: string
  targetName?: string
  sourceIcon?: string
  targetIcon?: string
}

export interface AllowedUser {
  id: string
  username: string
  avatar?: string
  addedAt?: string
}

export interface ClipboardEntry {
  trigger: string
  response: string
}

export function getErrorMessage(error: unknown, fallback: string): string {
  return friendlyErrorMessage(error, fallback)
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value : undefined
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
    : []
}

function asTriggerMap(value: unknown): Record<string, string[]> {
  if (!value || typeof value !== 'object') return {}
  const result: Record<string, string[]> = {}
  for (const [key, emojis] of Object.entries(value as Record<string, unknown>)) {
    const list = asStringArray(emojis)
    if (key.trim() !== '' && list.length > 0) result[key] = list
  }
  return result
}

function normalizeReaction(raw: unknown): ReactionConfig {
  const body = asRecord(raw)
  return {
    global: body.global !== false,
    enabledServers: asStringArray(body.enabledServers),
    enabledChannels: asStringArray(body.enabledChannels),
    textTriggers: asTriggerMap(body.textTriggers),
    userTriggers: asTriggerMap(body.userTriggers),
    enrichedServers: Array.isArray(body.enrichedServers)
      ? body.enrichedServers.map((item) => {
          const record = asRecord(item)
          return {
            id: asString(record.id) ?? '',
            name: asString(record.name) ?? 'Unknown Server',
            icon: asString(record.icon),
          }
        })
      : [],
    enrichedChannels: Array.isArray(body.enrichedChannels)
      ? body.enrichedChannels.map((item) => {
          const record = asRecord(item)
          return {
            id: asString(record.id) ?? '',
            name: asString(record.name) ?? 'Unknown Channel',
            guildName: asString(record.guildName) ?? 'Unknown Server',
            guildIcon: asString(record.guildIcon),
          }
        })
      : [],
  }
}

/**
 * POST /api/reaction persists the request body verbatim, so send the same
 * shape GET returns minus the server-computed enrichment lists.
 */
function toReactionSaveBody(config: ReactionConfig) {
  return {
    global: config.global,
    enabledServers: config.enabledServers,
    enabledChannels: config.enabledChannels,
    textTriggers: config.textTriggers,
    userTriggers: config.userTriggers,
  }
}

export async function fetchReaction(): Promise<ReactionConfig> {
  return normalizeReaction(await api.get('/api/reaction'))
}

export async function saveReaction(config: ReactionConfig): Promise<void> {
  await api.post('/api/reaction', toReactionSaveBody(config))
}

export async function validateEntity(kind: EntityKind, id: string): Promise<EntityMatch> {
  const raw = await api.post(`/api/validate/${kind}`, { id })
  const body = asRecord(raw)
  switch (kind) {
    case 'guild':
      return { id: asString(body.id) ?? id, label: asString(body.name) ?? id, detail: 'Server', iconUrl: asString(body.icon) }
    case 'channel':
      return {
        id: asString(body.id) ?? id,
        label: asString(body.name) ?? id,
        detail: asString(body.guildName),
        iconUrl: asString(body.guildIcon),
      }
    case 'user':
      return { id: asString(body.id) ?? id, label: asString(body.username) ?? id, detail: 'User', iconUrl: asString(body.avatar) }
    case 'mixed': {
      const type = asString(body.type) ?? 'channel'
      return {
        id: asString(body.id) ?? id,
        label: asString(body.name) ?? id,
        detail: `${type === 'user' ? 'User' : 'Channel'}${body.guildName ? ` · ${String(body.guildName)}` : ''}`,
        iconUrl: asString(body.icon),
      }
    }
  }
}

export async function validateMirrorChannel(
  id: string,
  role: 'source' | 'target',
  checkWebhook: boolean,
): Promise<EntityMatch> {
  const raw = await api.post(`/api/validate/mirror-channel?type=${role}`, { id, checkWebhook, type: role })
  const body = asRecord(raw)
  return {
    id,
    label: asString(body.name) ?? id,
    detail: asString(body.guildName),
    iconUrl: asString(body.icon),
  }
}

function normalizeMirrorRules(raw: unknown): MirrorRule[] {
  if (!Array.isArray(raw)) return []
  return raw.map((item) => {
    const body = asRecord(item)
    return {
      sourceId: asString(body.sourceId) ?? '',
      targetId: asString(body.targetId) ?? '',
      mode: body.mode === 'webhook' ? 'webhook' : 'normal',
      startTime: asString(body.startTime),
      sourceName: asString(body.sourceName),
      targetName: asString(body.targetName),
      sourceIcon: asString(body.sourceIcon),
      targetIcon: asString(body.targetIcon),
    }
  }).filter((rule) => rule.sourceId !== '' && rule.targetId !== '')
}

export async function fetchMirrorRules(): Promise<MirrorRule[]> {
  return normalizeMirrorRules(await api.get('/api/mirror'))
}

/** POST /api/mirror — body `{ sourceId, targetId, mode }`. */
export async function addMirrorRule(rule: Pick<MirrorRule, 'sourceId' | 'targetId' | 'mode'>): Promise<void> {
  await api.post('/api/mirror', { sourceId: rule.sourceId, targetId: rule.targetId, mode: rule.mode })
}

/** DELETE /api/mirror — body `{ sourceId }`. */
export async function deleteMirrorRule(sourceId: string): Promise<void> {
  await api.delete('/api/mirror', { sourceId })
}

function normalizeAllowedUsers(raw: unknown): AllowedUser[] {
  const users = asRecord(raw).allowedUsers
  if (!Array.isArray(users)) return []
  return users.map((item) => {
    const body = asRecord(item)
    return {
      id: asString(body.id) ?? '',
      username: asString(body.username) ?? 'Unknown User',
      avatar: asString(body.avatar),
      addedAt: asString(body.addedAt),
    }
  }).filter((user) => user.id !== '')
}

export async function fetchAllowedUsers(): Promise<AllowedUser[]> {
  return normalizeAllowedUsers(await api.get('/api/allowed'))
}

/** POST /api/allowed — body `{ action: 'add' | 'remove', id }`. */
export async function mutateAllowedUsers(action: 'add' | 'remove', id: string): Promise<void> {
  await api.post('/api/allowed', { action, id })
}

function normalizeClipboardEntries(raw: unknown): ClipboardEntry[] {
  const triggers = asRecord(raw).triggers
  if (!triggers || typeof triggers !== 'object') return []
  return Object.entries(triggers as Record<string, unknown>)
    .filter(([trigger]) => trigger.trim() !== '')
    .map(([trigger, response]) => ({ trigger, response: String(response ?? '') }))
}

export async function fetchClipboardEntries(): Promise<ClipboardEntry[]> {
  return normalizeClipboardEntries(await api.get('/api/clipboard'))
}

/** POST /api/clipboard — body `{ action: 'add', trigger, response }`. */
export async function addClipboardEntry(trigger: string, response: string): Promise<void> {
  await api.post('/api/clipboard', { action: 'add', trigger, response })
}

/** POST /api/clipboard — body `{ action: 'remove', trigger }`. */
export async function removeClipboardEntry(trigger: string): Promise<void> {
  await api.post('/api/clipboard', { action: 'remove', trigger })
}
