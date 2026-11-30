import * as React from 'react'
import { Skeleton as HeroSkeleton } from '@heroui/react'

import { cn } from '@/lib/utils'

/*
 * shadcn-compatible Skeleton backed by HeroUI v3 Skeleton (shimmer default).
 */

function Skeleton({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <HeroSkeleton className={cn('rounded-md', className)} {...props} />
  )
}

export { Skeleton }
