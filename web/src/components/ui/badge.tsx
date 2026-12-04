import * as React from 'react'
import { Chip, chipVariants } from '@heroui/react'
import type { ChipVariants } from '@heroui/react'

import { cn } from '@/lib/utils'

/*
 * shadcn-compatible Badge backed by HeroUI v3 Chip (HeroUI's Badge is a dot
 * indicator, not a label chip — Chip is the equivalent).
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
  default: {
    color: 'accent',
    variant: 'primary',
    extra: 'border-primary bg-primary text-primary-foreground',
  },
  secondary: {
    color: 'default',
    variant: 'secondary',
    extra: 'border-border bg-secondary text-secondary-foreground',
  },
  destructive: {
    color: 'danger',
    variant: 'soft',
    extra: 'border-destructive bg-destructive text-danger-foreground',
  },
  outline: {
    color: 'default',
    variant: 'tertiary',
    extra: 'border-border bg-card text-foreground',
  },
  ghost: {
    color: 'default',
    variant: 'soft',
    extra: 'border-transparent bg-secondary text-foreground',
  },
  link: {
    color: 'accent',
    variant: 'tertiary',
    extra: 'border-transparent bg-transparent text-info underline underline-offset-4',
  },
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
  const mergedClassName = cn(
    'rounded-[3px] border px-2 py-0.5 font-sans text-xs font-medium tracking-normal shadow-none',
    mapped.extra,
    className,
  )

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

export { Badge }
