import * as React from 'react'
import { Card as HeroCard } from '@heroui/react'

import { cn } from '@/lib/utils'

/*
 * shadcn-compatible Card backed by HeroUI v3 Card (compound API).
 * Same exports as before: Card, CardHeader, CardTitle, CardDescription,
 * CardAction, CardContent, CardFooter.
 */

function Card({
  className,
  size = 'default',
  children,
  ...props
}: React.ComponentProps<'div'> & { size?: 'default' | 'sm' }) {
  return (
    <HeroCard
      className={cn(
        'rounded-[4px] border border-border bg-card text-card-foreground shadow-[0_1px_2px_rgba(17,19,21,0.05)]',
        size === 'sm' && 'gap-2 p-3.5',
        className,
      )}
      {...props}
    >
      {children}
    </HeroCard>
  )
}

function CardHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <HeroCard.Header
      className={cn(
        // Grid layout (utilities layer) overrides HeroUI's flex column so a
        // CardAction still docks top-right next to the title.
        'grid auto-rows-min items-start gap-1 has-data-[slot=card-action]:grid-cols-[1fr_auto] has-data-[slot=card-description]:grid-rows-[auto_auto]',
        className,
      )}
      {...props}
    />
  )
}

function CardTitle({
  as: Tag = 'div',
  className,
  ...props
}: React.ComponentProps<'div'> & { as?: 'h2' | 'h3' | 'div' }) {
  return (
    <Tag
      data-slot="card-title"
      className={cn(
        'font-sans text-[15px] leading-snug font-semibold tracking-tight text-foreground',
        className,
      )}
      {...props}
    />
  )
}

function CardDescription({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <HeroCard.Description
      className={cn('text-xs text-muted-foreground', className)}
      {...props}
    />
  )
}

function CardAction({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="card-action"
      className={cn(
        'col-start-2 row-span-2 row-start-1 self-start justify-self-end',
        className,
      )}
      {...props}
    />
  )
}

function CardContent({ className, ...props }: React.ComponentProps<'div'>) {
  return <HeroCard.Content className={className} {...props} />
}

function CardFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <HeroCard.Footer
      className={cn('border-t border-separator pt-3', className)}
      {...props}
    />
  )
}

export {
  Card,
  CardHeader,
  CardFooter,
  CardTitle,
  CardAction,
  CardDescription,
  CardContent,
}
