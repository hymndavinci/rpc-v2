import * as React from 'react'
import { Avatar as HeroAvatar, AvatarGroup as HeroAvatarGroup } from '@heroui/react'

import { cn } from '@/lib/utils'

/*
 * shadcn-compatible Avatar backed by HeroUI v3 Avatar.
 * Size mapping preserves the old visual sizes (HeroUI's scale runs one step
 * larger: md = size-10, sm = size-8). All current usages override size via
 * className (size-5/6/7) anyway. --avatar-radius is set to 3px in index.css.
 */

const sizeMap = { default: 'sm', sm: 'sm', lg: 'md' } as const

function Avatar({
  className,
  size = 'default',
  ...props
}: Omit<React.ComponentProps<'div'>, 'color'> & {
  size?: 'default' | 'sm' | 'lg'
}) {
  return (
    <HeroAvatar
      data-slot="avatar"
      data-size={size}
      size={sizeMap[size]}
      className={cn(
        'group/avatar rounded-[3px] border border-border bg-secondary',
        className,
      )}
      {...props}
    />
  )
}

function AvatarImage({
  className,
  alt: _alt,
  ...props
}: React.ComponentProps<'img'>) {
  // HeroUI Avatar.Image has no `alt` prop — accept and drop it.
  return (
    <HeroAvatar.Image
      data-slot="avatar-image"
      className={cn('rounded-[2px] object-cover', className)}
      {...props}
    />
  )
}

function AvatarFallback({ className, ...props }: Omit<React.ComponentProps<'div'>, 'color'>) {
  return (
    <HeroAvatar.Fallback
      data-slot="avatar-fallback"
      className={cn('rounded-[2px] font-sans text-xs font-semibold text-foreground', className)}
      {...props}
    />
  )
}

function AvatarBadge({ className, ...props }: React.ComponentProps<'span'>) {
  return (
    <span
      data-slot="avatar-badge"
      className={cn(
        'absolute right-0 bottom-0 z-10 inline-flex items-center justify-center rounded-[2px] border border-card bg-status-online text-primary-foreground select-none',
        'group-data-[size=sm]/avatar:size-2 group-data-[size=sm]/avatar:[&>svg]:hidden',
        'group-data-[size=default]/avatar:size-2.5 group-data-[size=default]/avatar:[&>svg]:size-2',
        'group-data-[size=lg]/avatar:size-3 group-data-[size=lg]/avatar:[&>svg]:size-2',
        className,
      )}
      {...props}
    />
  )
}

function AvatarGroup({ className, ...props }: Omit<React.ComponentProps<'div'>, 'color'>) {
  return (
    <HeroAvatarGroup
      data-slot="avatar-group"
      size="sm"
      className={cn('group/avatar-group', className)}
      {...props}
    />
  )
}

function AvatarGroupCount({
  className,
  ...props
}: Omit<React.ComponentProps<'div'>, 'color'>) {
  return (
    <HeroAvatarGroup.Count
      data-slot="avatar-group-count"
      className={cn(
        'rounded-[3px] border border-border bg-secondary font-mono text-xs font-semibold tabular-nums text-foreground',
        className,
      )}
      {...props}
    />
  )
}

export {
  Avatar,
  AvatarImage,
  AvatarFallback,
  AvatarGroup,
  AvatarGroupCount,
  AvatarBadge,
}
