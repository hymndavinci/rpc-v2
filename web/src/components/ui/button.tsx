import * as React from 'react'
import { Button as HeroButton, buttonVariants } from '@heroui/react'
import type { ButtonVariants } from '@heroui/react'

import { cn } from '@/lib/utils'

/*
 * shadcn-compatible Button backed by HeroUI v3 Button.
 * Same props as before (variant / size / asChild / disabled / type), mapped
 * onto HeroUI variants. `type` defaults to "submit" like a native <button>
 * (React Aria would default to "button", which would silently break forms
 * that rely on implicit submission).
 */

type ShadcnButtonVariant =
  | 'default'
  | 'destructive'
  | 'ghost'
  | 'link'
  | 'outline'
  | 'secondary'
type ShadcnButtonSize =
  | 'default'
  | 'icon'
  | 'icon-lg'
  | 'icon-sm'
  | 'icon-xs'
  | 'lg'
  | 'sm'
  | 'xs'

const variantMap: Record<ShadcnButtonVariant, ButtonVariants['variant']> = {
  default: 'primary',
  destructive: 'danger-soft',
  ghost: 'ghost',
  link: 'ghost',
  outline: 'outline',
  secondary: 'secondary',
}

const sizeMap: Record<
  ShadcnButtonSize,
  { size: ButtonVariants['size']; isIconOnly?: boolean; extra?: string }
> = {
  default: { size: 'md' },
  xs: { size: 'sm', extra: 'h-6 px-2 text-xs' },
  sm: { size: 'sm' },
  lg: { size: 'lg' },
  icon: { size: 'md', isIconOnly: true },
  'icon-xs': { size: 'sm', isIconOnly: true },
  'icon-sm': { size: 'sm', isIconOnly: true },
  'icon-lg': { size: 'lg', isIconOnly: true },
}

export type ButtonProps = Omit<React.ComponentProps<'button'>, 'value'> & {
  value?: string
  variant?: ShadcnButtonVariant
  size?: ShadcnButtonSize
  asChild?: boolean
}

function Button({
  className,
  variant = 'default',
  size = 'default',
  asChild = false,
  type,
  disabled,
  children,
  ...props
}: ButtonProps) {
  const mapped = sizeMap[size]
  const heroVariant = variantMap[variant]
  const mergedClassName = cn(
    variant === 'link' && 'underline underline-offset-4 hover:underline',
    mapped.extra,
    className,
  )

  if (asChild && React.isValidElement(children)) {
    // No Radix Slot anymore: style the child element directly with the
    // HeroUI button classes (used for <a> / router <Link> children).
    const child = children as React.ReactElement<
      Record<string, unknown> & { className?: string }
    >
    return React.cloneElement(child, {
      ...props,
      ...(type !== undefined ? { type } : {}),
      ...(disabled !== undefined ? { disabled } : {}),
      className: cn(
        buttonVariants({
          variant: heroVariant,
          size: mapped.size,
          isIconOnly: mapped.isIconOnly,
        }),
        mergedClassName,
        child.props.className,
      ),
    })
  }

  return (
    <HeroButton
      type={type ?? 'submit'}
      variant={heroVariant}
      size={mapped.size}
      isIconOnly={mapped.isIconOnly}
      isDisabled={disabled}
      className={mergedClassName}
      // React Aria types DOM event handlers against Element rather than
      // HTMLButtonElement, so the remaining native button props need a cast.
      // They are forwarded to a real <button> at runtime; nothing changes.
      {...(props as React.ComponentProps<typeof HeroButton>)}
    >
      {children}
    </HeroButton>
  )
}

export { Button, buttonVariants }
