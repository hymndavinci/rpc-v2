import * as React from 'react'
import { Label as HeroLabel } from '@heroui/react'

import { cn } from '@/lib/utils'

/*
 * shadcn-compatible Label backed by HeroUI v3 Label (React Aria).
 */

function Label({
  className,
  ...props
}: React.ComponentProps<'label'>) {
  return (
    <HeroLabel
      className={cn(
        'flex items-center gap-2 font-sans text-xs leading-none font-medium text-foreground select-none',
        className,
      )}
      {...props}
    />
  )
}

export { Label }
