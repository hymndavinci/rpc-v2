import { api, type ApiRequestOptions } from './client'
import { asNonEmptyStringList, asNumber, asRecord, asString } from './normalize'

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
export async function fetchAi(options?: ApiRequestOptions): Promise<AiData> {
  const raw = await api.get<unknown>('/api/ai', { signal: options?.signal })
  const body = asRecord(raw)

  const extra: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(body)) {
    if ((ENRICHMENT_KEYS as readonly string[]).includes(key)) continue
    extra[key] = value
  }
  for (const key of CONFIG_KEYS) delete extra[key]

  const config: AiConfig = {
    global: body.global === true,
    enabledServers: asNonEmptyStringList(body.enabledServers),
    enabledChannels: asNonEmptyStringList(body.enabledChannels),
    dmUsers: asNonEmptyStringList(body.dmUsers),
    enabledGroups: asNonEmptyStringList(body.enabledGroups),
    enabledGroupsMention: asNonEmptyStringList(body.enabledGroupsMention),
    freeWillChannels: normalizeFreeWill(body.freeWillChannels),
    aiName: asString(body.aiName, 'bunnyjellycat'),
    backstory: asString(body.backstory),
    personality: asString(body.personality),
    rules: asString(body.rules),
    modelType: body.modelType === 'fast' ? 'fast' : 'slow',
    bannedWords: asNonEmptyStringList(body.bannedWords),
    disablePing: body.disablePing === true,
    blockedUsers: asNonEmptyStringList(body.blockedUsers),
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
