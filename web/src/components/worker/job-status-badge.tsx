import { Chip, type ChipVariants } from '@heroui/react'

const STATUS_CHIP: Record<
  string,
  { color: ChipVariants['color']; variant: ChipVariants['variant'] }
> = {
  queued: { color: 'warning', variant: 'soft' },
  processing: { color: 'accent', variant: 'primary' },
  done: { color: 'success', variant: 'soft' },
  failed: { color: 'danger', variant: 'soft' },
  cancelled: { color: 'default', variant: 'tertiary' },
}

export function JobStatusBadge({ status }: { status: string }) {
  const mapped = STATUS_CHIP[status] ?? { color: 'default', variant: 'secondary' }
  return (
    <Chip color={mapped.color} variant={mapped.variant} size="sm" className="uppercase">
      {status}
    </Chip>
  )
}
