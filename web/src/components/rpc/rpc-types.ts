import type { RpcActivityType, RpcConfig, RpcSpoofType, RpcTimeUnit } from '@/api/rpc'

/** Form shape: timestamps become value + unit pairs (legacy dashboard UX). */
export interface RpcFormValues {
  enabled: boolean
  type: RpcActivityType
  name: string
  applicationId: string
  details: string
  state: string
  enableProgressBar: boolean
  startTimeValue: string
  startUnit: RpcTimeUnit
  endTimeValue: string
  endUnit: Exclude<RpcTimeUnit, 'none'>
  spoofEnabled: boolean
  spoofType: RpcSpoofType
  gameSpoofing: boolean
  selectedGame: string
  largeImage: string
  largeText: string
  smallImage: string
  smallText: string
  button1Text: string
  button1Url: string
  button2Text: string
  button2Url: string
}

export const ACTIVITY_TYPES: Array<{ value: RpcActivityType; label: string }> = [
  { value: 'PLAYING', label: 'Playing' },
  { value: 'STREAMING', label: 'Streaming' },
  { value: 'LISTENING', label: 'Listening' },
  { value: 'WATCHING', label: 'Watching' },
  { value: 'COMPETING', label: 'Competing' },
]

export const START_UNITS: Array<{ value: RpcTimeUnit; label: string }> = [
  { value: 'none', label: 'Off' },
  { value: 'minute', label: 'Minutes' },
  { value: 'hour', label: 'Hours' },
  { value: 'day', label: 'Days' },
]

export const END_UNITS: Array<{ value: Exclude<RpcTimeUnit, 'none'>; label: string }> = [
  { value: 'minute', label: 'Minutes' },
  { value: 'hour', label: 'Hours' },
  { value: 'day', label: 'Days' },
]

export const SPOOF_TYPES: Array<{ value: RpcSpoofType; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'crunchyroll', label: 'Crunchyroll' },
  { value: 'playstation', label: 'PlayStation 5' },
]

export const GAME_SPOOF_PRESETS: Array<{ value: string; label: string }> = [
  { value: 'none', label: 'None' },
  { value: 'minecraft', label: 'Minecraft' },
  { value: 'genshin', label: 'Genshin Impact' },
  { value: 'valorant', label: 'VALORANT' },
  { value: 'league', label: 'League of Legends' },
  { value: 'gta5', label: 'Grand Theft Auto V' },
  { value: 'roblox', label: 'Roblox' },
  { value: 'rocketleague', label: 'Rocket League' },
  { value: 'apex', label: 'Apex Legends' },
  { value: 'cyberpunk', label: 'Cyberpunk 2077' },
  { value: 'forzahorizon5', label: 'Forza Horizon 5' },
  { value: 'monsterhunterrise', label: 'Monster Hunter Rise' },
  { value: 'csgo', label: 'CS:GO' },
  { value: 'dota2', label: 'Dota 2' },
  { value: 'rust', label: 'Rust' },
  { value: 'terraria', label: 'Terraria' },
  { value: 'seaofthieves', label: 'Sea of Thieves' },
  { value: 'fivem', label: 'FiveM' },
  { value: 'ragemp', label: 'Rage Multiplayer' },
  { value: 'novarp', label: 'NovaRP' },
  { value: 'raconrp', label: 'Racon Roleplay' },
]

export function gameSpoofLabel(value: string): string {
  return GAME_SPOOF_PRESETS.find((game) => game.value === value)?.label ?? value
}

const MS_PER_MINUTE = 60_000

/** Legacy conversion: value + unit → millisecond offset (`calculateMs` in cmd_rpc.ejs). */
export function timeUnitToMs(value: string, unit: RpcTimeUnit): number {
  const amount = Number.parseInt(value, 10)
  if (!Number.isFinite(amount) || amount <= 0 || unit === 'none') return 0
  const multiplier = unit === 'minute' ? MS_PER_MINUTE : unit === 'hour' ? MS_PER_MINUTE * 60 : MS_PER_MINUTE * 60 * 24
  return amount * multiplier
}

/** Inverse of `timeUnitToMs`, matching the legacy load decomposition. */
export function msToTimeUnit(ms: number): { value: string; unit: RpcTimeUnit } {
  if (!Number.isFinite(ms) || ms <= 0) return { value: '', unit: 'none' }
  if (ms >= MS_PER_MINUTE * 60 * 24 && ms % (MS_PER_MINUTE * 60 * 24) === 0) {
    return { value: String(ms / (MS_PER_MINUTE * 60 * 24)), unit: 'day' }
  }
  if (ms >= MS_PER_MINUTE * 60 && ms % (MS_PER_MINUTE * 60) === 0) {
    return { value: String(ms / (MS_PER_MINUTE * 60)), unit: 'hour' }
  }
  if (ms >= MS_PER_MINUTE) return { value: String(Math.floor(ms / MS_PER_MINUTE)), unit: 'minute' }
  return { value: '', unit: 'none' }
}

export function toFormValues(config: RpcConfig): RpcFormValues {
  const start = msToTimeUnit(config.startTimestamp)
  const end = msToTimeUnit(config.endTimestamp)
  return {
    enabled: config.enabled,
    type: config.type,
    name: config.name,
    applicationId: config.applicationId,
    details: config.details,
    state: config.state,
    enableProgressBar: config.enableProgressBar,
    startTimeValue: start.value,
    startUnit: start.unit,
    endTimeValue: end.value,
    endUnit: end.unit === 'none' ? 'minute' : end.unit,
    spoofEnabled: config.spoofEnabled,
    spoofType: config.spoofType,
    gameSpoofing: config.gameSpoofing,
    selectedGame: config.selectedGame || 'none',
    largeImage: config.largeImage,
    largeText: config.largeText,
    smallImage: config.smallImage,
    smallText: config.smallText,
    button1Text: config.button1Text,
    button1Url: config.button1Url,
    button2Text: config.button2Text,
    button2Url: config.button2Url,
  }
}

export function toRpcConfig(values: RpcFormValues): RpcConfig {
  return {
    enabled: values.enabled,
    type: values.type,
    name: values.name,
    applicationId: values.applicationId.trim(),
    details: values.details,
    state: values.state,
    largeImage: values.largeImage.trim(),
    largeText: values.largeText,
    smallImage: values.smallImage.trim(),
    smallText: values.smallText,
    button1Text: values.button1Text,
    button1Url: values.button1Url.trim(),
    button2Text: values.button2Text,
    button2Url: values.button2Url.trim(),
    enableProgressBar: values.enableProgressBar,
    startTimestamp: timeUnitToMs(values.startTimeValue, values.startUnit),
    endTimestamp: timeUnitToMs(values.endTimeValue, values.endUnit),
    spoofEnabled: values.spoofEnabled,
    spoofType: values.spoofType,
    gameSpoofing: values.gameSpoofing,
    selectedGame: values.selectedGame,
  }
}

export const EMPTY_RPC_FORM: RpcFormValues = toFormValues({
  enabled: false,
  type: 'PLAYING',
  name: 'bunnyjellycat',
  applicationId: '',
  details: '',
  state: '',
  largeImage: '',
  largeText: '',
  smallImage: '',
  smallText: '',
  button1Text: '',
  button1Url: '',
  button2Text: '',
  button2Url: '',
  enableProgressBar: false,
  startTimestamp: 0,
  endTimestamp: 0,
  spoofEnabled: false,
  spoofType: 'none',
  gameSpoofing: false,
  selectedGame: 'none',
})
