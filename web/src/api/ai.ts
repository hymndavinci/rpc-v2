import { api } from './client'

export function aiConfigQueryKey(accountIndex: number | null) {
  return ['ai', 'config', accountIndex] as const
}

export type AiModelType = 'slow' | 'fast'

export interface FreeWillChannel {
  id: string
  delay: number
}

/** Shape of the stored `ai_config.json` (aiManager DEFAULT_CONFIG). */
export interface AiConfig {
  global: boolean
  enabledServers: string[]
  enabledChannels: string[]
  dmUsers: string[]
  enabledGroups: string[]
  enabledGroupsMention: string[]
  freeWillChannels: FreeWillChannel[]
  aiName: string
  backstory: string
  personality: string
  rules: string
  modelType: AiModelType
  bannedWords: string[]
  disablePing: boolean
  blockedUsers: string[]
}

export interface EnrichedServer {
  id: string
  name: string
  icon: string
}

export interface AiData {
  config: AiConfig
  enrichedServers: EnrichedServer[]
  /** Unrecognized config keys, preserved verbatim because POST saves the whole body. */
  extra: Record<string, unknown>
}

const CONFIG_KEYS = [
  'global',
  'enabledServers',
  'enabledChannels',
  'dmUsers',
  'enabledGroups',
  'enabledGroupsMention',
  'freeWillChannels',
  'aiName',
  'backstory',
  'personality',
  'rules',
  'modelType',
  'bannedWords',
  'disablePing',
  'blockedUsers',
] as const

const ENRICHMENT_KEYS = [
  'enrichedServers',
  'enrichedChannels',
  'enrichedGroups',
  'enrichedFreeWill',
  'enrichedUsers',
  'enrichedBlockedUsers',
] as const

function asRecord(value: unknown): Record<string, unknown> {
  return value !== null && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

function asString(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item.trim() !== '')
    : []
}

function asNumber(value: unknown, fallback = 0): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback
}

function normalizeFreeWill(value: unknown): FreeWillChannel[] {
  if (!Array.isArray(value)) return []
  return value
    .map((item): FreeWillChannel => {
      if (item !== null && typeof item === 'object') {
        const rec = asRecord(item)
        return { id: asString(rec.id), delay: Math.max(0, asNumber(rec.delay)) }
      }
      return { id: typeof item === 'string' ? item : '', delay: 0 }
    })
    .filter((entry) => entry.id !== '')
}

function normalizeEnrichedServers(value: unknown): EnrichedServer[] {
  if (!Array.isArray(value)) return []
  return value
    .map((item) => {
      const rec = asRecord(item)
      return {
        id: asString(rec.id),
        name: asString(rec.name, 'Unknown Server'),
        icon: asString(rec.icon),
      }
    })
    .filter((server) => server.id !== '')
}

/**
 * GET /api/ai — the stored config plus server-computed `enriched*` lists.
 * Known config fields are extracted; enrichment lists are dropped from the
 * save payload while any other custom keys round-trip untouched.
 */
export async function fetchAi(): Promise<AiData> {
  const raw = await api.get<unknown>('/api/ai')
  const body = asRecord(raw)

  const extra: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(body)) {
    if ((ENRICHMENT_KEYS as readonly string[]).includes(key)) continue
    extra[key] = value
  }
  for (const key of CONFIG_KEYS) delete extra[key]

  const config: AiConfig = {
    global: body.global === true,
    enabledServers: asStringArray(body.enabledServers),
    enabledChannels: asStringArray(body.enabledChannels),
    dmUsers: asStringArray(body.dmUsers),
    enabledGroups: asStringArray(body.enabledGroups),
    enabledGroupsMention: asStringArray(body.enabledGroupsMention),
    freeWillChannels: normalizeFreeWill(body.freeWillChannels),
    aiName: asString(body.aiName, 'Hymn'),
    backstory: asString(body.backstory),
    personality: asString(body.personality),
    rules: asString(body.rules),
    modelType: body.modelType === 'fast' ? 'fast' : 'slow',
    bannedWords: asStringArray(body.bannedWords),
    disablePing: body.disablePing === true,
    blockedUsers: asStringArray(body.blockedUsers),
  }

  return {
    config,
    enrichedServers: normalizeEnrichedServers(body.enrichedServers),
    extra,
  }
}

/** POST /api/ai persists the request body verbatim via `saveData(req.body)`. */
export function buildAiSaveBody(data: Pick<AiData, 'config' | 'extra'>): Record<string, unknown> {
  return { ...data.extra, ...data.config }
}

export async function saveAi(data: Pick<AiData, 'config' | 'extra'>): Promise<void> {
  await api.post('/api/ai', buildAiSaveBody(data))
}
