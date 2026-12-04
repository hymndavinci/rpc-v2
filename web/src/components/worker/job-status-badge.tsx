import { Chip, type ChipVariants } from '@heroui/react'

import { cn } from '@/lib/utils'

const STATUS_CHIP: Record<
  string,
  { color: ChipVariants['color']; variant: ChipVariants['variant']; className: string }
> = {
  queued: {
    color: 'warning',
    variant: 'soft',
    className: 'border-transparent bg-warning text-warning-foreground',
  },
  processing: {
    color: 'accent',
    variant: 'primary',
    className: 'border-border/25 bg-primary font-semibold text-primary-foreground',
  },
  done: {
    color: 'success',
    variant: 'soft',
    className: 'border-transparent bg-success text-success-foreground',
  },
  failed: {
    color: 'danger',
    variant: 'soft',
    className: 'border-transparent bg-destructive text-danger-foreground',
  },
  cancelled: {
    color: 'default',
    variant: 'tertiary',
    className: 'border-separator bg-secondary text-secondary-foreground',
  },
}

export function JobStatusBadge({ status }: { status: string }) {
  const mapped = STATUS_CHIP[status] ?? {
    color: 'default',
    variant: 'secondary',
    className: 'border-separator bg-secondary text-secondary-foreground',
  }
  return (
    <Chip
      color={mapped.color}
      variant={mapped.variant}
      size="sm"
      className={cn(
        'rounded-[3px] border px-2 py-0.5 font-sans text-xs font-medium capitalize',
        mapped.className,
      )}
    >
      {status}
    </Chip>
  )
}
