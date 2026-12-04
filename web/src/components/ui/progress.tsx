import * as React from 'react'
import { ProgressBar as HeroProgressBar } from '@heroui/react'

import { cn } from '@/lib/utils'

/*
 * shadcn-compatible Progress backed by HeroUI v3 ProgressBar.
 * `value: null` (indeterminate) maps to undefined.
 */

function Progress({
  className,
  value,
  max,
  ...props
}: Omit<React.ComponentProps<'div'>, 'color'> & {
  value?: number | null
  max?: number
}) {
  return (
    <HeroProgressBar
      value={value ?? undefined}
      isIndeterminate={value === null}
      maxValue={max}
      size="md"
      className={cn('w-full', className)}
      {...props}
    >
      <HeroProgressBar.Track className="h-2 overflow-hidden rounded-[2px] border border-border bg-secondary">
        <HeroProgressBar.Fill className="rounded-none bg-info" />
      </HeroProgressBar.Track>
    </HeroProgressBar>
  )
}

export { Progress }
