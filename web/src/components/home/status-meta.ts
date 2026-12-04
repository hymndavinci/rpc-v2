import type { PresenceStatus } from '@/api/home'
import type { StatusTone } from '@/components/ui/status-badge'

export interface StatusMeta {
  label: string
  tone: StatusTone
  dotClassName: string
}

export const STATUS_META: Record<PresenceStatus, StatusMeta> = {
  online: {
    label: 'Online',
    tone: 'online',
    dotClassName: 'bg-status-online',
  },
  idle: {
    label: 'Idle',
    tone: 'idle',
    dotClassName: 'bg-status-idle',
  },
  dnd: {
    label: 'Do not disturb',
    tone: 'dnd',
    dotClassName: 'bg-status-dnd',
  },
  invisible: {
    label: 'Invisible',
    tone: 'offline',
    dotClassName: 'bg-status-offline',
  },
}

export const PRESENCE_STATUSES = (
  ['online', 'idle', 'dnd', 'invisible'] as const satisfies readonly PresenceStatus[]
).map((value) => ({ value, ...STATUS_META[value] }))

export function resolveStatus(rawStatus: string | null | undefined): PresenceStatus {
  switch ((rawStatus ?? '').toLowerCase()) {
    case 'idle':
      return 'idle'
    case 'dnd':
      return 'dnd'
    case 'invisible':
    case 'offline':
      return 'invisible'
    default:
      return 'online'
  }
}
