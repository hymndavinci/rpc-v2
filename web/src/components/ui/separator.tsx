import * as React from 'react'
import { Separator as HeroSeparator } from '@heroui/react'

import { cn } from '@/lib/utils'

/*
 * shadcn-compatible Separator backed by HeroUI v3 Separator.
 */

function Separator({
  className,
  orientation = 'horizontal',
  decorative = true,
  ...props
}: React.ComponentProps<'div'> & {
  orientation?: 'horizontal' | 'vertical'
  decorative?: boolean
}) {
  return (
    <HeroSeparator
      orientation={orientation}
      isDecorative={decorative}
      className={cn(
        'bg-separator',
        orientation === 'horizontal' ? 'h-px w-full' : 'w-px self-stretch',
        className,
      )}
      {...props}
    />
  )
}

export { Separator }
