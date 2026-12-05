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
        'min-w-0 rounded-[4px] border border-border bg-card text-card-foreground shadow-[0_1px_2px_rgba(17,19,21,0.05)]',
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
        // CardAction stacks cleanly on mobile and docks top-right on sm+.
        'grid min-w-0 auto-rows-min grid-cols-1 items-start gap-x-3 gap-y-1 sm:has-data-[slot=card-action]:grid-cols-[minmax(0,1fr)_auto] has-data-[slot=card-description]:grid-rows-[auto_auto]',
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
        'mt-2 justify-self-start sm:col-start-2 sm:row-span-2 sm:row-start-1 sm:mt-0 sm:self-start sm:justify-self-end',
        className,
      )}
      {...props}
    />
  )
}

function CardContent({ className, ...props }: React.ComponentProps<'div'>) {
  return <HeroCard.Content className={cn('min-w-0', className)} {...props} />
}

function CardFooter({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <HeroCard.Footer
      className={cn('min-w-0 border-t border-separator pt-3', className)}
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
