import * as React from 'react'
import { ScrollShadow as HeroScrollShadow } from '@heroui/react'

import { cn } from '@/lib/utils'

/*
 * shadcn-compatible ScrollArea backed by HeroUI v3 ScrollShadow + native
 * overflow (ScrollShadow only adds the fade affordance; the consumer sets
 * overflow). Uses the native scrollbar.
 */

function ScrollArea({
  className,
  children,
  ...props
}: React.ComponentProps<'div'>) {
  return (
    <HeroScrollShadow
      orientation="vertical"
      className={cn('relative min-w-0 max-w-full overflow-x-hidden overflow-y-auto', className)}
      {...props}
    >
      {children}
    </HeroScrollShadow>
  )
}

export { ScrollArea }
