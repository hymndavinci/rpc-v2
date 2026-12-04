import * as React from 'react'

import { cn } from '@/lib/utils'

export type StatusTone = 'online' | 'idle' | 'dnd' | 'offline' | 'info'

export interface StatusPillProps extends Omit<React.ComponentProps<'span'>, 'children'> {
  tone: StatusTone
  label: string
  pulse?: boolean
}

const toneClasses: Record<StatusTone, { container: string; dot: string }> = {
  online: {
    container:
      'border-success/30 bg-[#F0FDF4] text-[#166534] dark:border-[#166534] dark:bg-[#052E16]/80 dark:text-[#4ADE80]',
    dot: 'bg-status-online',
  },
  idle: {
    container:
      'border-warning/35 bg-[#FFFBEB] text-warning-text dark:border-[#854D0E] dark:bg-[#422006]/80 dark:text-[#FBBF24]',
    dot: 'bg-status-idle',
  },
  dnd: {
    container:
      'border-destructive/30 bg-[#FEF2F2] text-[#991B1B] dark:border-[#991B1B] dark:bg-[#450A0A]/80 dark:text-[#F87171]',
    dot: 'bg-status-dnd',
  },
  offline: {
    container: 'border-border bg-secondary text-foreground/80',
    dot: 'bg-status-offline',
  },
  info: {
    container:
      'border-info/30 bg-[#EEF2FF] text-[#3730A3] dark:border-[#1E40AF] dark:bg-[#172554]/80 dark:text-[#93C5FD]',
    dot: 'bg-info',
  },
}

function StatusPill({
  tone,
  label,
  pulse = false,
  className,
  ...props
}: StatusPillProps) {
  const styles = toneClasses[tone]

  return (
    <span
      data-slot="status-pill"
      data-tone={tone}
      className={cn(
        'inline-flex items-center gap-1.5 rounded-[3px] border px-2 py-0.5 font-sans text-xs leading-tight font-medium whitespace-nowrap select-none',
        styles.container,
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className={cn(
          'size-2 shrink-0 rounded-[1px]',
          styles.dot,
          pulse && 'motion-safe:animate-pulse',
        )}
      />
      <span>{label}</span>
    </span>
  )
}

export { StatusPill, StatusPill as SemanticStatusBadge }
