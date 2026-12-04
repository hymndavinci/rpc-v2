import * as React from 'react'
import { TextArea as HeroTextArea } from '@heroui/react'

import { cn } from '@/lib/utils'

/*
 * shadcn-compatible Textarea backed by HeroUI v3 TextArea (standalone use).
 * Takes the native `disabled` prop.
 */

function Textarea({
  className,
  ...props
}: React.ComponentProps<'textarea'>) {
  return (
    <HeroTextArea
      fullWidth
      className={cn(
        'min-h-16 w-full rounded-[3px] border border-input bg-card text-foreground shadow-none transition-[border-color,background-color] duration-150 placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ring aria-[invalid=true]:border-destructive aria-[invalid=true]:focus-visible:border-destructive aria-[invalid=true]:focus-visible:outline-destructive',
        className,
      )}
      {...props}
    />
  )
}

export { Textarea }
