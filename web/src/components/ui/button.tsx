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

const operateVariantClasses: Record<ShadcnButtonVariant, string> = {
  default:
    'border border-primary bg-primary text-primary-foreground shadow-none hover:bg-primary/88 active:scale-100 data-[pressed=true]:scale-100',
  secondary:
    'border border-border bg-secondary text-secondary-foreground shadow-none hover:bg-secondary/75 active:scale-100 data-[pressed=true]:scale-100',
  outline:
    'border border-border bg-card text-foreground shadow-none hover:bg-secondary active:scale-100 data-[pressed=true]:scale-100',
  destructive:
    'border border-destructive bg-destructive text-danger-foreground shadow-none hover:bg-destructive/90 active:scale-100 data-[pressed=true]:scale-100',
  ghost:
    'border border-transparent bg-transparent text-foreground shadow-none hover:bg-secondary active:scale-100 data-[pressed=true]:scale-100',
  link:
    'border border-transparent bg-transparent text-info shadow-none underline-offset-4 hover:underline active:scale-100 data-[pressed=true]:scale-100',
}

const sizeMap: Record<
  ShadcnButtonSize,
  { size: ButtonVariants['size']; isIconOnly?: boolean; extra?: string }
> = {
  default: { size: 'md' },
  xs: { size: 'sm', extra: 'h-7 px-2.5 text-xs' },
  sm: { size: 'sm' },
  lg: { size: 'lg' },
  icon: { size: 'md', isIconOnly: true },
  'icon-xs': { size: 'sm', isIconOnly: true, extra: 'size-7' },
  'icon-sm': { size: 'sm', isIconOnly: true, extra: 'size-8' },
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
    'rounded-[3px] font-sans font-medium tracking-normal transition-[background-color,border-color,color,opacity] duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring data-[focus-visible=true]:outline-2 data-[focus-visible=true]:outline-offset-2 data-[focus-visible=true]:outline-ring disabled:pointer-events-none disabled:opacity-50',
    operateVariantClasses[variant],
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

export { Button }
