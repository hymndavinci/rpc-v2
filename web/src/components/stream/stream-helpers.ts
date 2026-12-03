import type {
  StreamConfig,
  StreamConfigPatch,
  StreamPreset,
  StreamType,
} from '@/api/stream'

export interface StreamFormState {
  guildId: string
  channelId: string
  preset: string
  streamType: StreamType
  color: string
  customInput: string
  autoReconnect: boolean
  autoStart: boolean
}

export type VideoSourceMode = 'solid' | 'local'

export const DEFAULT_FORM_STATE: StreamFormState = {
  guildId: '',
  channelId: '',
  preset: 'ultra-light',
  streamType: 'go-live',
  color: '0x11111b',
  customInput: '',
  autoReconnect: true,
  autoStart: false,
}

export const DEFAULT_LOCAL_VIDEO = 'data/stream-default.mp4'

export const COLOR_PRESETS = [
  { value: '0x11111b', hex: '#11111b', label: 'Midnight' },
  { value: '0x0f172a', hex: '#0f172a', label: 'Slate' },
  { value: '0x18181b', hex: '#18181b', label: 'Zinc' },
  { value: '0x1e1b4b', hex: '#1e1b4b', label: 'Indigo' },
  { value: '0x052e16', hex: '#052e16', label: 'Forest' },
  { value: '0x000000', hex: '#000000', label: 'Black' },
] as const

export const BADGE_MILESTONE_HOURS = [12, 24, 100, 250, 500, 1000] as const

export function configToFormState(config: StreamConfig): StreamFormState {
  const trimmedInput = config.customInput.trim()
  return {
    guildId: config.guildId,
    channelId: config.channelId,
    preset: config.preset,
    streamType: config.streamType,
    color: config.color,
    customInput: trimmedInput.includes('://') ? '' : config.customInput,
    autoReconnect: config.autoReconnect,
    autoStart: config.autoStart,
  }
}

export function formStateToPatch(form: StreamFormState): StreamConfigPatch {
  return {
    guildId: form.guildId.trim(),
    channelId: form.channelId.trim(),
    preset: form.preset,
    streamType: form.streamType,
    color: form.color.trim() || '0x11111b',
    customInput: form.customInput.trim(),
    autoReconnect: form.autoReconnect,
    autoStart: form.autoStart,
  }
}

export function areFormsEqual(a: StreamFormState, b: StreamFormState): boolean {
  const pa = formStateToPatch(a)
  const pb = formStateToPatch(b)
  return (
    pa.guildId === pb.guildId &&
    pa.channelId === pb.channelId &&
    pa.preset === pb.preset &&
    pa.streamType === pb.streamType &&
    pa.color === pb.color &&
    pa.customInput === pb.customInput &&
    pa.autoReconnect === pb.autoReconnect &&
    pa.autoStart === pb.autoStart
  )
}

export function inferVideoSourceMode(customInput: string): VideoSourceMode {
  const trimmed = customInput.trim()
  if (trimmed === '' || trimmed.includes('://')) return 'solid'
  return 'local'
}

export function formatSessionDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  return [hours, minutes, seconds].map((part) => String(part).padStart(2, '0')).join(':')
}

export function formatTotalDuration(ms: number): string {
  const totalMinutes = Math.max(0, Math.floor(ms / 60_000))
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return `${hours}h ${minutes}m`
}

export function colorToPickerHex(raw: string): string {
  const cleaned = raw.trim().replace(/^0x/i, '').replace(/^#/, '')
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned.toLowerCase()}`
  }
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const expanded = cleaned
      .split('')
      .map((ch) => `${ch}${ch}`)
      .join('')
      .toLowerCase()
    return `#${expanded}`
  }
  return '#11111b'
}

export function pickerHexTo0x(hex: string): string {
  return `0x${hex.replace(/^#/, '').toLowerCase()}`
}

export function formatActiveTelemetry(preset: StreamPreset | undefined, streamType: StreamType): string {
  const modeLabel = streamType === 'camera' ? 'Camera' : 'Go Live'
  if (!preset) return modeLabel
  return `${preset.width}×${preset.height} · ${preset.fps} FPS · ~${preset.bitrate} kbps · ${modeLabel}`
}

export function getBadgeMilestoneProgress(totalMs: number) {
  const totalHours = Math.max(0, totalMs / 3_600_000)
  const nextTier = BADGE_MILESTONE_HOURS.find((tier) => totalHours < tier) ?? null

  if (nextTier === null) {
    return {
      percent: 100,
      label: '1000h max milestone reached',
    }
  }

  const nextIndex = BADGE_MILESTONE_HOURS.indexOf(nextTier)
  const prevTier = nextIndex > 0 ? BADGE_MILESTONE_HOURS[nextIndex - 1] : 0
  const percent = Math.min(
    100,
    Math.max(0, Math.round(((totalHours - prevTier) / (nextTier - prevTier)) * 100)),
  )
  const remainingHours = Math.max(0, nextTier - totalHours)
  const remainingText =
    remainingHours < 1
      ? `${Math.max(1, Math.ceil(remainingHours * 60))}m left`
      : `${remainingHours >= 10 ? Math.round(remainingHours) : remainingHours.toFixed(1)}h left`

  return {
    percent,
    label: `${remainingText} to ${nextTier}h tier`,
  }
}
