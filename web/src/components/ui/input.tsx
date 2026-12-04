import * as React from 'react'
import { Input as HeroInput } from '@heroui/react'

import { cn } from '@/lib/utils'

/*
 * shadcn-compatible Input backed by HeroUI v3 Input (standalone use, no
 * TextField wrapper needed). HeroUI's Input takes the native `disabled`
 * prop; everything else (value, onChange, placeholder, ref from
 * react-hook-form) passes through.
 */

function Input({
  className,
  type,
  ...props
}: React.ComponentProps<'input'>) {
  return (
    <HeroInput
      type={type}
      fullWidth
      className={cn(
        'w-full rounded-[3px] border border-input bg-card text-foreground shadow-none transition-[border-color,background-color] duration-150 placeholder:text-muted-foreground focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ring aria-[invalid=true]:border-destructive aria-[invalid=true]:focus-visible:border-destructive aria-[invalid=true]:focus-visible:outline-destructive',
        className,
      )}
      {...props}
    />
  )
}

export { Input }
