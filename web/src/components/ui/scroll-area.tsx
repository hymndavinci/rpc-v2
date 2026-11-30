import * as React from 'react'
import { ScrollShadow as HeroScrollShadow } from '@heroui/react'

import { cn } from '@/lib/utils'

/*
 * shadcn-compatible ScrollArea backed by HeroUI v3 ScrollShadow + native
 * overflow (ScrollShadow only adds the fade affordance; the consumer sets
 * overflow). ScrollBar is a no-op — the native scrollbar is used.
 */

function ScrollArea({
  className,
  children,
  ...props
}: React.ComponentProps<'div'>) {
  return (
    <HeroScrollShadow
      orientation="vertical"
      className={cn('relative overflow-auto', className)}
      {...props}
    >
      {children}
    </HeroScrollShadow>
  )
}

function ScrollBar(_props: {
  className?: string
  orientation?: 'horizontal' | 'vertical'
}) {
  return null
}

export { ScrollArea, ScrollBar }
