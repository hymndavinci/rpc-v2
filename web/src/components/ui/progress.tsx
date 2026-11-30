import * as React from 'react'
import { ProgressBar as HeroProgressBar } from '@heroui/react'

import { cn } from '@/lib/utils'

/*
 * shadcn-compatible Progress backed by HeroUI v3 ProgressBar (size sm =
 * h-1 track, matching the old bar). `value: null` (indeterminate) maps to
 * undefined.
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
      size="sm"
      className={cn('w-full', className)}
      {...props}
    >
      <HeroProgressBar.Track>
        <HeroProgressBar.Fill />
      </HeroProgressBar.Track>
    </HeroProgressBar>
  )
}

export { Progress }
