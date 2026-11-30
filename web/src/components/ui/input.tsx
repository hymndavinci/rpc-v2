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
      className={cn('w-full', className)}
      {...props}
    />
  )
}

export { Input }
