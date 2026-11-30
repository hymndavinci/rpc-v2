import * as React from 'react'
import { Chip, chipVariants } from '@heroui/react'
import type { ChipVariants } from '@heroui/react'

import { cn } from '@/lib/utils'

/*
 * shadcn-compatible Badge backed by HeroUI v3 Chip (HeroUI's Badge is a dot
 * indicator, not a label pill — Chip is the equivalent).
 */

type ShadcnBadgeVariant =
  | 'default'
  | 'destructive'
  | 'ghost'
  | 'link'
  | 'outline'
  | 'secondary'

const variantMap: Record<
  ShadcnBadgeVariant,
  { color: ChipVariants['color']; variant: ChipVariants['variant']; extra?: string }
> = {
  default: { color: 'accent', variant: 'primary' },
  secondary: { color: 'default', variant: 'secondary' },
  destructive: { color: 'danger', variant: 'soft' },
  outline: { color: 'default', variant: 'tertiary' },
  ghost: { color: 'default', variant: 'soft' },
  link: { color: 'accent', variant: 'tertiary', extra: 'underline underline-offset-4' },
}

function Badge({
  className,
  variant = 'default',
  asChild = false,
  children,
  ...props
}: Omit<React.ComponentProps<'span'>, 'color'> & {
  variant?: ShadcnBadgeVariant
  asChild?: boolean
}) {
  const mapped = variantMap[variant]
  const mergedClassName = cn(mapped.extra, className)

  if (asChild && React.isValidElement(children)) {
    const child = children as React.ReactElement<{ className?: string }>
    return React.cloneElement(child, {
      className: cn(
        chipVariants({ color: mapped.color, variant: mapped.variant, size: 'sm' }),
        mergedClassName,
        child.props.className,
      ),
    })
  }

  return (
    <Chip
      color={mapped.color}
      variant={mapped.variant}
      size="sm"
      className={mergedClassName}
      {...props}
    >
      {children}
    </Chip>
  )
}

// API compatibility: nothing outside ui/ imports badgeVariants, but keep the
// name available (mapped onto HeroUI's chipVariants).
export { Badge, chipVariants as badgeVariants }
