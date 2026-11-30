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
      className={cn('min-h-16 w-full', className)}
      {...props}
    />
  )
}

export { Textarea }
