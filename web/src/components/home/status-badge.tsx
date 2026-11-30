import { Chip } from '@heroui/react'

import { cn } from '@/lib/utils'
import type { PresenceStatus } from '@/api/home'

interface StatusMeta {
  label: string
  dotClassName: string
  chipColor: 'success' | 'warning' | 'danger' | 'default'
}

const STATUS_META: Record<PresenceStatus, StatusMeta> = {
  online: { label: 'Online', dotClassName: 'bg-status-online', chipColor: 'success' },
  idle: { label: 'Idle', dotClassName: 'bg-status-idle', chipColor: 'warning' },
  dnd: { label: 'Do not disturb', dotClassName: 'bg-status-dnd', chipColor: 'danger' },
  invisible: { label: 'Invisible', dotClassName: 'bg-status-offline', chipColor: 'default' },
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

export function StatusBadge({ status }: { status: string | null | undefined }) {
  const meta = STATUS_META[resolveStatus(status)]
  return (
    <Chip color={meta.chipColor} variant="soft" size="sm" className="gap-1">
      <span aria-hidden="true" className={cn('size-2 rounded-full', meta.dotClassName)} />
      {meta.label}
    </Chip>
  )
}
