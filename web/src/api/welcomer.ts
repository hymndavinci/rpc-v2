import { api } from './client'

export function welcomerQueryKey(accountIndex: number | null) {
  return ['welcomer', accountIndex] as const
}
export function welcomerGuildsQueryKey(accountIndex: number | null) {
  return ['discord-guilds', accountIndex] as const
}

export type WelcomeType = 'text' | 'card'

export interface WelcomerConfig {
  textcolor: string
  welcomeType: WelcomeType
  textMessage: string
  cardMessage: string
}

export interface WelcomerSetup extends WelcomerConfig {
  guildId: string
  guildName: string
  icon?: string
  channelId: string
  channelName: string
  template: string
  background: string
}

export interface GuildOption {
  id: string
  name: string
  icon?: string
}

export interface WelcomerData {
  setups: WelcomerSetup[]
  config: WelcomerConfig
}

const DEFAULT_CONFIG: WelcomerConfig = {
  textcolor: 'white',
  welcomeType: 'card',
  textMessage: 'hey {user} welcome to the {server} you are {count} member',
  cardMessage: 'WELCOME TO {server}\n{user}\nMember #{count}',
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

function normalizeWelcomeType(value: unknown): WelcomeType {
  return value === 'text' ? 'text' : 'card'
}

function normalizeConfig(raw: unknown): WelcomerConfig {
  const body = asRecord(raw)
  return {
    textcolor:
      typeof body.textcolor === 'string' && body.textcolor.trim() !== ''
        ? body.textcolor
        : DEFAULT_CONFIG.textcolor,
    welcomeType: normalizeWelcomeType(body.welcomeType),
    textMessage:
      typeof body.textMessage === 'string' ? body.textMessage : DEFAULT_CONFIG.textMessage,
    cardMessage:
      typeof body.cardMessage === 'string' ? body.cardMessage : DEFAULT_CONFIG.cardMessage,
  }
}

function normalizeSetups(raw: unknown): WelcomerSetup[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((item): WelcomerSetup => {
      const body = asRecord(item)
      const icon = typeof body.icon === 'string' && body.icon.trim() !== '' ? body.icon : undefined
      return {
        ...normalizeConfig(body),
        guildId: typeof body.guildId === 'string' ? body.guildId : '',
        guildName: typeof body.guildName === 'string' ? body.guildName : 'Unknown server',
        icon,
        channelId: typeof body.channelId === 'string' ? body.channelId : '',
        channelName: typeof body.channelName === 'string' ? body.channelName : 'unknown-channel',
        template: typeof body.template === 'string' ? body.template : 'custom',
        background: typeof body.background === 'string' ? body.background : '',
      }
    })
    .filter((setup) => setup.guildId !== '' && setup.channelId !== '')
}

/** GET /api/welcomer — `{ setups: [...], config }` with per-guild enrichment. */
export async function fetchWelcomer(): Promise<WelcomerData> {
  const body = asRecord(await api.get('/api/welcomer'))
  return {
    setups: normalizeSetups(body.setups),
    config: normalizeConfig(body.config),
  }
}

function normalizeGuilds(raw: unknown): GuildOption[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((item): GuildOption => {
      const body = asRecord(item)
      return {
        id: typeof body.id === 'string' ? body.id : '',
        name: typeof body.name === 'string' ? body.name : 'Unknown server',
        icon: typeof body.icon === 'string' ? body.icon : undefined,
      }
    })
    .filter((guild) => guild.id !== '')
}

/** GET /api/discord/guilds — servers of the active account. */
export async function fetchGuilds(): Promise<GuildOption[]> {
  return normalizeGuilds(await api.get('/api/discord/guilds'))
}

export interface SaveWelcomerSetupInput {
  guildId: string
  channelId: string
  template: string
  background: string
  /** Any canvas fill color; hex (`#8b5cf6`) or a CSS name. */
  textcolor: string
  welcomeType: WelcomeType
  textMessage: string
  cardMessage: string
}

/**
 * POST /api/welcomer — body `{ action: 'add', ... }`.
 * The backend keys setups by guild, so adding an existing guild overwrites it.
 */
export async function saveWelcomerSetup(input: SaveWelcomerSetupInput): Promise<void> {
  await api.post('/api/welcomer', { action: 'add', ...input })
}

/** POST /api/welcomer — body `{ action: 'remove', guildId }`. */
export async function removeWelcomerSetup(guildId: string): Promise<void> {
  await api.post('/api/welcomer', { action: 'remove', guildId })
}

/**
 * POST /api/welcomer — body `{ action: 'saveConfig', ... }`; also pushes the
 * values into every existing setup on the backend.
 */
export async function saveWelcomerConfig(config: WelcomerConfig): Promise<void> {
  await api.post('/api/welcomer', { action: 'saveConfig', ...config })
}
