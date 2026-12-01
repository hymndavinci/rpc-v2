import * as React from 'react'
import { Alert as HeroAlert } from '@heroui/react'

import { cn } from '@/lib/utils'

/*
 * shadcn-compatible Alert backed by HeroUI v3 Alert.
 * shadcn children are flat (<Icon/><AlertTitle/><AlertDescription/>) while
 * HeroUI wants Indicator + Content(Title, Description), so Alert splits its
 * children: the first non-Title/Description/Action element becomes the
 * Indicator, Title/Description go into Content, and AlertAction renders as a
 * non-shrinking trailing flex slot so actions never overlap alert text.
 */

type AlertVariant = 'default' | 'destructive'

function Alert({
  className,
  variant = 'default',
  children,
  ...props
}: React.ComponentProps<'div'> & { variant?: AlertVariant }) {
  const childArray = React.Children.toArray(children)
  let indicator: React.ReactNode = null
  const content: React.ReactNode[] = []
  const actions: React.ReactNode[] = []

  for (const child of childArray) {
    if (React.isValidElement(child)) {
      if (child.type === AlertAction) {
        actions.push(child)
        continue
      }
      if (child.type === AlertTitle || child.type === AlertDescription) {
        content.push(child)
        continue
      }
      if (indicator === null) {
        indicator = child
        continue
      }
    }
    content.push(child)
  }

  return (
    <HeroAlert
      status={variant === 'destructive' ? 'danger' : 'default'}
      className={cn('relative', className)}
      {...props}
    >
      {indicator !== null && (
        <HeroAlert.Indicator className="shrink-0">{indicator}</HeroAlert.Indicator>
      )}
      {content.length > 0 && (
        <HeroAlert.Content className="min-w-0 flex-1">{content}</HeroAlert.Content>
      )}
      {actions}
    </HeroAlert>
  )
}

function AlertTitle({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <HeroAlert.Title
      className={cn(
        '[&_a]:underline [&_a]:underline-offset-3 [&_a]:hover:text-foreground',
        className,
      )}
      {...props}
    />
  )
}

function AlertDescription({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <HeroAlert.Description
      className={cn(
        'text-balance md:text-pretty [&_a]:underline [&_a]:underline-offset-3 [&_a]:hover:text-foreground [&_p:not(:last-child)]:mb-4',
        className,
      )}
      {...props}
    />
  )
}

function AlertAction({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-action"
      className={cn('ml-auto shrink-0 self-start', className)}
      {...props}
    />
  )
}

export { Alert, AlertTitle, AlertDescription, AlertAction }
