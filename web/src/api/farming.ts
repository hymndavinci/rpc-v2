import { useQuery } from '@tanstack/react-query'

import { api, createQueryRetry } from './client'

export const FARMING_POLL_MS = 4_000

const DISCORD_SNOWFLAKE_RE = /^\d{15,22}$/

export const farmingKeys = {
  guilds: (accountIndex: number | null) => ['farming', 'guilds', accountIndex] as const,
  channels: (accountIndex: number | null, guildId: string) =>
    ['farming', 'channels', accountIndex, guildId] as const,
  fisherStatus: (accountIndex: number | null) =>
    ['farming', 'fisher', 'status', accountIndex] as const,
  owoStatus: (accountIndex: number | null) =>
    ['farming', 'owo', 'status', accountIndex] as const,
}

export type FarmingRunStatus =
  | 'RUNNING'
  | 'BREAK'
  | 'PAUSED'
  | 'CAPTCHA_PAUSED'
  | 'STOPPED'

export interface FarmingGuildOption {
  id: string
  name: string
  iconUrl: string | null
}

export interface FarmingChannelOption {
  id: string
  name: string
  type: string | number
  parentName: string | null
}

export interface BreakConfig {
  enabled: boolean
  workMin: number
  workMax: number
  restMin: number
  restMax: number
  longBreakEvery: number
  longRestMin: number
  longRestMax: number
  quietStart: string
  quietEnd: string
  quietJitterMin: number
  timezone: string
}

export interface BreakStatus {
  enabled: boolean
  onBreak: boolean
  remainingMs: number
  remainingText: string
  reason: string
  wakeAt: number
  nextBreakInMs: number
  nextBreakText: string
  breaksTaken: number
}

export interface FisherConfig {
  guildId: string
  channelId: string
  cooldownSec: number
  autoStart: boolean
  autoSell: boolean
  autoDaily: boolean
  moreFish: boolean
  moreTreasures: boolean
  boostsLength: 5 | 20
  autoBuyBaits: boolean
  bait: string
  autoUpdateInventory: boolean
  captchaAutoSolve: boolean
  ocrApiKey: string
  breakConfig: BreakConfig
}

export type FisherConfigPatch = Partial<Omit<FisherConfig, 'breakConfig'>> & {
  breakConfig?: Partial<BreakConfig>
}

export interface FisherCatchEntry {
  at: number
  summary: string
  items: string[]
}

export interface FisherRuntime {
  status: FarmingRunStatus
  running: boolean
  paused: boolean
  onBreak: boolean
  captchaPaused: boolean
  captchaAutoSolve: boolean
  captchaSolving: boolean
  captchaRegens: number
  captchaLastError: string | null
  startedAt: number
  uptimeSec: number
  fishCount: number
  streak: number
  catchPerHour: number
  balance: string
  level: number | null
  lastCatchAt: number
  breakStatus: BreakStatus
  recentCatches: FisherCatchEntry[]
  logs: string[]
}

export interface FisherStatusData {
  config: FisherConfig
  runtime: FisherRuntime
}

export type FisherAction = 'sell' | 'daily' | 'profile' | 'more_fish' | 'more_treasures'

export const OWO_RARITIES = [
  'common',
  'uncommon',
  'rare',
  'epic',
  'mythical',
  'legendary',
  'gem',
  'fabled',
  'special',
  'hidden',
  'distorted',
] as const

export type OwoRarity = (typeof OWO_RARITIES)[number]
export type OwoCoinSide = 'heads' | 'tails'

export interface OwoTimedCommandConfig {
  enabled: boolean
  minSec: number
  maxSec: number
}

export interface OwoTargetedTimedCommandConfig extends OwoTimedCommandConfig {
  targetUserId: string
}

export interface OwoRarityCommandConfig extends OwoTimedCommandConfig {
  rarities: OwoRarity[]
}

export interface OwoCoinflipCommandConfig extends OwoTimedCommandConfig {
  bet: number
  side: OwoCoinSide
  maxLoss: number
}

export interface OwoSlotsCommandConfig extends OwoTimedCommandConfig {
  bet: number
  maxLoss: number
}

export interface OwoCommandsConfig {
  hunt: OwoTimedCommandConfig
  battle: OwoTimedCommandConfig
  owoText: OwoTimedCommandConfig
  pray: OwoTargetedTimedCommandConfig
  curse: OwoTargetedTimedCommandConfig
  daily: { enabled: boolean }
  cookie: { enabled: boolean; targetUserId: string }
  lottery: { enabled: boolean; amount: number }
  sell: OwoRarityCommandConfig
  sac: OwoRarityCommandConfig
  coinflip: OwoCoinflipCommandConfig
  slots: OwoSlotsCommandConfig
}

export interface OwoConfig {
  guildId: string
  channelId: string
  prefix: string
  autoStart: boolean
  shortForm: boolean
  commands: OwoCommandsConfig
  breakConfig: BreakConfig
}

export type OwoConfigPatch = Partial<Omit<OwoConfig, 'commands' | 'breakConfig'>> & {
  commands?: { [K in keyof OwoCommandsConfig]?: Partial<OwoCommandsConfig[K]> }
  breakConfig?: Partial<BreakConfig>
}

export interface OwoEventEntry {
  type: string
  message: string
  at: number
}

export interface OwoRuntime {
  status: FarmingRunStatus
  running: boolean
  paused: boolean
  onBreak: boolean
  captchaPaused: boolean
  startedAt: number | null
  uptimeSec: number
  commandsSent: number
  hunts: number
  battles: number
  owos: number
  cowoncy: number | null
  netGamble: number
  breakStatus: BreakStatus
  recentEvents: OwoEventEntry[]
  logs: string[]
}

export interface OwoStatusData {
  config: OwoConfig
  runtime: OwoRuntime
}

export type OwoAction = 'hunt' | 'battle' | 'daily' | 'cash' | 'zoo' | 'inv' | 'sell'

export interface StartTargetPayload {
  guildId?: string
  channelId?: string
}

export const DEFAULT_BREAK_CONFIG: BreakConfig = {
  enabled: true,
  workMin: 45,
  workMax: 90,
  restMin: 10,
  restMax: 25,
  longBreakEvery: 3,
  longRestMin: 35,
  longRestMax: 65,
  quietStart: '23:30',
  quietEnd: '06:30',
  quietJitterMin: 20,
  timezone: '',
}

export const DEFAULT_FISHER_CONFIG: FisherConfig = {
  guildId: '',
  channelId: '',
  cooldownSec: 3.8,
  autoStart: false,
  autoSell: false,
  autoDaily: false,
  moreFish: false,
  moreTreasures: false,
  boostsLength: 5,
  autoBuyBaits: false,
  bait: '',
  autoUpdateInventory: false,
  captchaAutoSolve: false,
  ocrApiKey: '',
  breakConfig: { ...DEFAULT_BREAK_CONFIG },
}

export const DEFAULT_OWO_CONFIG: OwoConfig = {
  guildId: '',
  channelId: '',
  prefix: 'owo ',
  autoStart: false,
  shortForm: true,
  commands: {
    hunt: { enabled: true, minSec: 16, maxSec: 20 },
    battle: { enabled: true, minSec: 16, maxSec: 20 },
    owoText: { enabled: true, minSec: 11, maxSec: 15 },
    pray: { enabled: false, minSec: 310, maxSec: 400, targetUserId: '' },
    curse: { enabled: false, minSec: 310, maxSec: 400, targetUserId: '' },
    daily: { enabled: true },
    cookie: { enabled: false, targetUserId: '' },
    lottery: { enabled: false, amount: 1 },
    sell: { enabled: false, minSec: 120, maxSec: 240, rarities: ['common', 'uncommon', 'rare'] },
    sac: { enabled: false, minSec: 120, maxSec: 240, rarities: ['common', 'uncommon', 'rare'] },
    coinflip: { enabled: false, minSec: 18, maxSec: 24, bet: 100, side: 'heads', maxLoss: 5000 },
    slots: { enabled: false, minSec: 18, maxSec: 24, bet: 100, maxLoss: 5000 },
  },
  breakConfig: { ...DEFAULT_BREAK_CONFIG },
}

const VALID_RARITY_SET = new Set<string>(OWO_RARITIES)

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

function asBoolean(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback
}

function asStringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

function normalizeRunStatus(value: unknown): FarmingRunStatus {
  if (
    value === 'RUNNING' ||
    value === 'BREAK' ||
    value === 'PAUSED' ||
    value === 'CAPTCHA_PAUSED' ||
    value === 'STOPPED'
  ) {
    return value
  }
  return 'STOPPED'
}

function normalizeBreakConfig(raw: unknown): BreakConfig {
  const rec = asRecord(raw)
  return {
    enabled: asBoolean(rec.enabled, DEFAULT_BREAK_CONFIG.enabled),
    workMin: asNumber(rec.workMin, DEFAULT_BREAK_CONFIG.workMin),
    workMax: asNumber(rec.workMax, DEFAULT_BREAK_CONFIG.workMax),
    restMin: asNumber(rec.restMin, DEFAULT_BREAK_CONFIG.restMin),
    restMax: asNumber(rec.restMax, DEFAULT_BREAK_CONFIG.restMax),
    longBreakEvery: asNumber(rec.longBreakEvery, DEFAULT_BREAK_CONFIG.longBreakEvery),
    longRestMin: asNumber(rec.longRestMin, DEFAULT_BREAK_CONFIG.longRestMin),
    longRestMax: asNumber(rec.longRestMax, DEFAULT_BREAK_CONFIG.longRestMax),
    quietStart: asString(rec.quietStart, DEFAULT_BREAK_CONFIG.quietStart),
    quietEnd: asString(rec.quietEnd, DEFAULT_BREAK_CONFIG.quietEnd),
    quietJitterMin: asNumber(rec.quietJitterMin, DEFAULT_BREAK_CONFIG.quietJitterMin),
    timezone: asString(rec.timezone, DEFAULT_BREAK_CONFIG.timezone),
  }
}

function normalizeBreakStatus(raw: unknown): BreakStatus {
  const rec = asRecord(raw)
  return {
    enabled: asBoolean(rec.enabled, DEFAULT_BREAK_CONFIG.enabled),
    onBreak: asBoolean(rec.onBreak, false),
    remainingMs: Math.max(0, asNumber(rec.remainingMs, 0)),
    remainingText: asString(rec.remainingText),
    reason: asString(rec.reason),
    wakeAt: Math.max(0, asNumber(rec.wakeAt, 0)),
    nextBreakInMs: Math.max(0, asNumber(rec.nextBreakInMs, 0)),
    nextBreakText: asString(rec.nextBreakText),
    breaksTaken: Math.max(0, asNumber(rec.breaksTaken, 0)),
  }
}

function normalizeFisherConfig(raw: unknown): FisherConfig {
  const rec = asRecord(raw)
  return {
    guildId: asString(rec.guildId),
    channelId: asString(rec.channelId),
    cooldownSec: asNumber(rec.cooldownSec, DEFAULT_FISHER_CONFIG.cooldownSec),
    autoStart: asBoolean(rec.autoStart, DEFAULT_FISHER_CONFIG.autoStart),
    autoSell: asBoolean(rec.autoSell, DEFAULT_FISHER_CONFIG.autoSell),
    autoDaily: asBoolean(rec.autoDaily, DEFAULT_FISHER_CONFIG.autoDaily),
    moreFish: asBoolean(rec.moreFish, DEFAULT_FISHER_CONFIG.moreFish),
    moreTreasures: asBoolean(rec.moreTreasures, DEFAULT_FISHER_CONFIG.moreTreasures),
    boostsLength: rec.boostsLength === 20 ? 20 : 5,
    autoBuyBaits: asBoolean(rec.autoBuyBaits, DEFAULT_FISHER_CONFIG.autoBuyBaits),
    bait: asString(rec.bait),
    autoUpdateInventory: asBoolean(rec.autoUpdateInventory, DEFAULT_FISHER_CONFIG.autoUpdateInventory),
    captchaAutoSolve: asBoolean(rec.captchaAutoSolve, DEFAULT_FISHER_CONFIG.captchaAutoSolve),
    ocrApiKey: asString(rec.ocrApiKey, DEFAULT_FISHER_CONFIG.ocrApiKey),
    breakConfig: normalizeBreakConfig(rec.breakConfig),
  }
}

function normalizeCatchEntry(raw: unknown): FisherCatchEntry | null {
  const rec = asRecord(raw)
  const summary = asString(rec.summary).trim()
  if (summary === '') return null
  return {
    at: asNumber(rec.at, 0),
    summary,
    items: asStringList(rec.items),
  }
}

function normalizeFisherRuntime(raw: unknown): FisherRuntime {
  const rec = asRecord(raw)
  const status = normalizeRunStatus(rec.status)
  const catches = Array.isArray(rec.recentCatches)
    ? rec.recentCatches
        .map(normalizeCatchEntry)
        .filter((item): item is FisherCatchEntry => item !== null)
    : []

  return {
    status,
    running: asBoolean(rec.running, status === 'RUNNING' || status === 'BREAK'),
    paused: asBoolean(rec.paused, status === 'PAUSED'),
    onBreak: asBoolean(rec.onBreak, status === 'BREAK'),
    captchaPaused: asBoolean(rec.captchaPaused, status === 'CAPTCHA_PAUSED'),
    captchaAutoSolve: asBoolean(rec.captchaAutoSolve, false),
    captchaSolving: asBoolean(rec.captchaSolving, false),
    captchaRegens: Math.max(0, asNumber(rec.captchaRegens, 0)),
    captchaLastError: optionalString(rec.captchaLastError),
    startedAt: Math.max(0, asNumber(rec.startedAt, 0)),
    uptimeSec: Math.max(0, asNumber(rec.uptimeSec, 0)),
    fishCount: Math.max(0, asNumber(rec.fishCount, 0)),
    streak: Math.max(0, asNumber(rec.streak, 0)),
    catchPerHour: Math.max(0, asNumber(rec.catchPerHour, 0)),
    balance: asString(rec.balance),
    level: optionalNumber(rec.level),
    lastCatchAt: Math.max(0, asNumber(rec.lastCatchAt, 0)),
    breakStatus: normalizeBreakStatus(rec.breakStatus),
    recentCatches: catches,
    logs: asStringList(rec.logs),
  }
}

export function normalizeFisherStatus(raw: unknown): FisherStatusData {
  const rec = asRecord(raw)
  const nested = rec.config === undefined && rec.status && typeof rec.status === 'object'
    ? asRecord(rec.status)
    : rec
  return {
    config: normalizeFisherConfig(nested.config),
    runtime: normalizeFisherRuntime(nested.runtime),
  }
}

function normalizeRarities(raw: unknown, fallback: readonly OwoRarity[]): OwoRarity[] {
  if (!Array.isArray(raw)) return [...fallback]
  const out: OwoRarity[] = []
  const seen = new Set<string>()
  for (const item of raw) {
    if (typeof item !== 'string') continue
    const lower = item.trim().toLowerCase()
    if (VALID_RARITY_SET.has(lower) && !seen.has(lower)) {
      seen.add(lower)
      out.push(lower as OwoRarity)
    }
  }
  return out
}

function normalizeTimedCommand(
  raw: unknown,
  fallback: OwoTimedCommandConfig,
): OwoTimedCommandConfig {
  const rec = asRecord(raw)
  return {
    enabled: asBoolean(rec.enabled, fallback.enabled),
    minSec: asNumber(rec.minSec, fallback.minSec),
    maxSec: asNumber(rec.maxSec, fallback.maxSec),
  }
}

function normalizeOwoConfig(raw: unknown): OwoConfig {
  const rec = asRecord(raw)
  const cmds = asRecord(rec.commands)
  const defs = DEFAULT_OWO_CONFIG.commands
  const prayRec = asRecord(cmds.pray)
  const curseRec = asRecord(cmds.curse)
  const dailyRec = asRecord(cmds.daily)
  const cookieRec = asRecord(cmds.cookie)
  const lotteryRec = asRecord(cmds.lottery)
  const sellRec = asRecord(cmds.sell)
  const sacRec = asRecord(cmds.sac)
  const cfRec = asRecord(cmds.coinflip)
  const slotsRec = asRecord(cmds.slots)

  return {
    guildId: asString(rec.guildId),
    channelId: asString(rec.channelId),
    prefix: asString(rec.prefix, DEFAULT_OWO_CONFIG.prefix) || DEFAULT_OWO_CONFIG.prefix,
    autoStart: asBoolean(rec.autoStart, DEFAULT_OWO_CONFIG.autoStart),
    shortForm: asBoolean(rec.shortForm, DEFAULT_OWO_CONFIG.shortForm),
    commands: {
      hunt: normalizeTimedCommand(cmds.hunt, defs.hunt),
      battle: normalizeTimedCommand(cmds.battle, defs.battle),
      owoText: normalizeTimedCommand(cmds.owoText, defs.owoText),
      pray: {
        ...normalizeTimedCommand(prayRec, defs.pray),
        targetUserId: asString(prayRec.targetUserId),
      },
      curse: {
        ...normalizeTimedCommand(curseRec, defs.curse),
        targetUserId: asString(curseRec.targetUserId),
      },
      daily: {
        enabled: asBoolean(dailyRec.enabled, defs.daily.enabled),
      },
      cookie: {
        enabled: asBoolean(cookieRec.enabled, defs.cookie.enabled),
        targetUserId: asString(cookieRec.targetUserId),
      },
      lottery: {
        enabled: asBoolean(lotteryRec.enabled, defs.lottery.enabled),
        amount: asNumber(lotteryRec.amount, defs.lottery.amount),
      },
      sell: {
        ...normalizeTimedCommand(sellRec, defs.sell),
        rarities: normalizeRarities(sellRec.rarities, defs.sell.rarities),
      },
      sac: {
        ...normalizeTimedCommand(sacRec, defs.sac),
        rarities: normalizeRarities(sacRec.rarities, defs.sac.rarities),
      },
      coinflip: {
        ...normalizeTimedCommand(cfRec, defs.coinflip),
        bet: asNumber(cfRec.bet, defs.coinflip.bet),
        side: cfRec.side === 'tails' ? 'tails' : 'heads',
        maxLoss: asNumber(cfRec.maxLoss, defs.coinflip.maxLoss),
      },
      slots: {
        ...normalizeTimedCommand(slotsRec, defs.slots),
        bet: asNumber(slotsRec.bet, defs.slots.bet),
        maxLoss: asNumber(slotsRec.maxLoss, defs.slots.maxLoss),
      },
    },
    breakConfig: normalizeBreakConfig(rec.breakConfig),
  }
}

function normalizeOwoEvent(raw: unknown): OwoEventEntry | null {
  const rec = asRecord(raw)
  const message = asString(rec.message).trim()
  if (message === '') return null
  return {
    type: asString(rec.type, 'info'),
    message,
    at: asNumber(rec.at, 0),
  }
}

function normalizeOwoRuntime(raw: unknown): OwoRuntime {
  const rec = asRecord(raw)
  const status = normalizeRunStatus(rec.status)
  const events = Array.isArray(rec.recentEvents)
    ? rec.recentEvents
        .map(normalizeOwoEvent)
        .filter((item): item is OwoEventEntry => item !== null)
    : []

  return {
    status,
    running: asBoolean(rec.running, status === 'RUNNING' || status === 'BREAK'),
    paused: asBoolean(rec.paused, status === 'PAUSED'),
    onBreak: asBoolean(rec.onBreak, status === 'BREAK'),
    captchaPaused: asBoolean(rec.captchaPaused, status === 'CAPTCHA_PAUSED'),
    startedAt: optionalNumber(rec.startedAt),
    uptimeSec: Math.max(0, asNumber(rec.uptimeSec, 0)),
    commandsSent: Math.max(0, asNumber(rec.commandsSent, 0)),
    hunts: Math.max(0, asNumber(rec.hunts, 0)),
    battles: Math.max(0, asNumber(rec.battles, 0)),
    owos: Math.max(0, asNumber(rec.owos, 0)),
    cowoncy: optionalNumber(rec.cowoncy),
    netGamble: asNumber(rec.netGamble, 0),
    breakStatus: normalizeBreakStatus(rec.breakStatus),
    recentEvents: events,
    logs: asStringList(rec.logs),
  }
}

export function normalizeOwoStatus(raw: unknown): OwoStatusData {
  const rec = asRecord(raw)
  const nested = rec.config === undefined && rec.status && typeof rec.status === 'object'
    ? asRecord(rec.status)
    : rec
  return {
    config: normalizeOwoConfig(nested.config),
    runtime: normalizeOwoRuntime(nested.runtime),
  }
}

function normalizeGuild(raw: unknown): FarmingGuildOption | null {
  const rec = asRecord(raw)
  const id = asString(rec.id).trim()
  if (id === '') return null
  return {
    id,
    name: asString(rec.name, id),
    iconUrl: optionalString(rec.iconUrl),
  }
}

function normalizeChannel(raw: unknown): FarmingChannelOption | null {
  const rec = asRecord(raw)
  const id = asString(rec.id).trim()
  if (id === '') return null
  return {
    id,
    name: asString(rec.name, id),
    type: typeof rec.type === 'number' || typeof rec.type === 'string' ? rec.type : 'GUILD_TEXT',
    parentName: optionalString(rec.parentName),
  }
}

export async function fetchFarmingGuilds(): Promise<FarmingGuildOption[]> {
  const rec = asRecord(await api.get<unknown>('/api/farming/guilds'))
  const list = Array.isArray(rec.guilds) ? rec.guilds : []
  return list.map(normalizeGuild).filter((item): item is FarmingGuildOption => item !== null)
}

export function useFarmingGuilds(accountIndex: number | null) {
  return useQuery({
    queryKey: farmingKeys.guilds(accountIndex),
    queryFn: fetchFarmingGuilds,
    staleTime: 30_000,
    retry: createQueryRetry(1),
  })
}

export async function fetchFarmingChannels(guildId: string): Promise<FarmingChannelOption[]> {
  const rec = asRecord(
    await api.get<unknown>(`/api/farming/channels/${encodeURIComponent(guildId)}`),
  )
  const list = Array.isArray(rec.channels) ? rec.channels : []
  return list.map(normalizeChannel).filter((item): item is FarmingChannelOption => item !== null)
}

export function useFarmingChannels(accountIndex: number | null, guildId: string) {
  const trimmed = guildId.trim()
  return useQuery({
    queryKey: farmingKeys.channels(accountIndex, trimmed),
    queryFn: () => fetchFarmingChannels(trimmed),
    enabled: DISCORD_SNOWFLAKE_RE.test(trimmed),
    staleTime: 15_000,
    retry: createQueryRetry(1),
  })
}

// --- Virtual Fisher ---

export async function fetchFisherStatus(): Promise<FisherStatusData> {
  return normalizeFisherStatus(await api.get<unknown>('/api/farming/fisher/status'))
}

export function useFisherStatus(hidden: boolean, accountIndex: number | null) {
  return useQuery({
    queryKey: farmingKeys.fisherStatus(accountIndex),
    queryFn: fetchFisherStatus,
    refetchInterval: hidden ? false : FARMING_POLL_MS,
    retry: createQueryRetry(1),
  })
}

export async function saveFisherConfig(patch: FisherConfigPatch): Promise<FisherStatusData> {
  return normalizeFisherStatus(await api.post<unknown>('/api/farming/fisher/config', patch))
}

export async function startFisher(target?: StartTargetPayload): Promise<unknown> {
  return api.post<unknown>('/api/farming/fisher/start', target ?? {})
}

export async function stopFisher(): Promise<unknown> {
  return api.post<unknown>('/api/farming/fisher/stop')
}

export async function pauseFisher(): Promise<unknown> {
  return api.post<unknown>('/api/farming/fisher/pause')
}

export async function resumeFisher(): Promise<unknown> {
  return api.post<unknown>('/api/farming/fisher/resume')
}

export async function skipFisherBreak(): Promise<unknown> {
  return api.post<unknown>('/api/farming/fisher/skip-break')
}

export async function triggerFisherAction(action: FisherAction): Promise<unknown> {
  return api.post<unknown>('/api/farming/fisher/action', { action })
}

// --- OwO Bot ---

export async function fetchOwoStatus(): Promise<OwoStatusData> {
  return normalizeOwoStatus(await api.get<unknown>('/api/farming/owo/status'))
}

export function useOwoStatus(hidden: boolean, accountIndex: number | null) {
  return useQuery({
    queryKey: farmingKeys.owoStatus(accountIndex),
    queryFn: fetchOwoStatus,
    refetchInterval: hidden ? false : FARMING_POLL_MS,
    retry: createQueryRetry(1),
  })
}

export async function saveOwoConfig(patch: OwoConfigPatch): Promise<OwoStatusData> {
  return normalizeOwoStatus(await api.post<unknown>('/api/farming/owo/config', patch))
}

export async function startOwo(target?: StartTargetPayload): Promise<unknown> {
  return api.post<unknown>('/api/farming/owo/start', target ?? {})
}

export async function stopOwo(): Promise<unknown> {
  return api.post<unknown>('/api/farming/owo/stop')
}

export async function pauseOwo(): Promise<unknown> {
  return api.post<unknown>('/api/farming/owo/pause')
}

export async function resumeOwo(): Promise<unknown> {
  return api.post<unknown>('/api/farming/owo/resume')
}

export async function skipOwoBreak(): Promise<unknown> {
  return api.post<unknown>('/api/farming/owo/skip-break')
}

export async function triggerOwoAction(action: OwoAction): Promise<unknown> {
  return api.post<unknown>('/api/farming/owo/action', { action })
}
