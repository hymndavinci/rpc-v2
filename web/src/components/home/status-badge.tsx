import { Chip } from '@heroui/react'

import { cn } from '@/lib/utils'
import { STATUS_META, resolveStatus } from './status-meta'

export function StatusBadge({ status }: { status: string | null | undefined }) {
  const meta = STATUS_META[resolveStatus(status)]
  return (
    <Chip color={meta.chipColor} variant="soft" size="sm" className="gap-1">
      <span aria-hidden="true" className={cn('size-2 rounded-full', meta.dotClassName)} />
      {meta.label}
    </Chip>
  )
}
