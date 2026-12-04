import * as React from 'react'
import { AlertDialog as HeroAlertDialog, useOverlayState } from '@heroui/react'

import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'

/*
 * shadcn-compatible AlertDialog backed by HeroUI v3 AlertDialog.
 * Same structure as the Dialog adapter: useOverlayState root, hidden trigger
 * injection for controlled trigger-less dialogs, plain-div Header/Media/
 * Description/Footer with the old shadcn classes (the Header/Footer
 * group-data-[size] selectors still work — the Dialog carries
 * group/alert-dialog-content + data-size).
 * Action/Cancel close the dialog after the caller's onClick, UNLESS the
 * handler called event.preventDefault() — several feature dialogs rely on
 * that Radix behaviour to stay open while a mutation runs.
 * HeroUI's AlertDialog backdrop is isDismissable=false by default, matching
 * Radix (no outside-click / Escape dismiss).
 */

const AlertDialogCloseContext = React.createContext<() => void>(() => {})

function AlertDialog({
  open,
  defaultOpen,
  onOpenChange,
  children,
}: {
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  children?: React.ReactNode
}) {
  const state = useOverlayState({ isOpen: open, defaultOpen, onOpenChange })
  const childArray = React.Children.toArray(children)
  const hasTrigger = childArray.some(
    (child) =>
      React.isValidElement(child) && child.type === AlertDialogTrigger,
  )

  return (
    <AlertDialogCloseContext.Provider value={state.close}>
      {/* AlertDialogRoot has no `state` prop (unlike Modal) — pass the
          controlled open state directly, per useOverlayState's docs. */}
      <HeroAlertDialog isOpen={state.isOpen} onOpenChange={state.setOpen}>
        {!hasTrigger && (
          <HeroAlertDialog.Trigger>
            <span className="hidden" aria-hidden="true" />
          </HeroAlertDialog.Trigger>
        )}
        {children}
      </HeroAlertDialog>
    </AlertDialogCloseContext.Provider>
  )
}

function AlertDialogTrigger({
  asChild = false,
  children,
  className,
}: {
  asChild?: boolean
  children?: React.ReactNode
  className?: string
}) {
  if (asChild && React.isValidElement(children)) {
    const childProps = children.props as { disabled?: boolean; isDisabled?: boolean }
    if (childProps.disabled || childProps.isDisabled) {
      return (
        <span className={cn('inline-flex pointer-events-none', className)} aria-disabled="true">
          {children}
        </span>
      )
    }
    return <HeroAlertDialog.Trigger className={className}>{children}</HeroAlertDialog.Trigger>
  }
  return (
    <HeroAlertDialog.Trigger className={className}>
      <Button type="button">{children}</Button>
    </HeroAlertDialog.Trigger>
  )
}

function AlertDialogPortal({ children }: { children?: React.ReactNode }) {
  return <>{children}</>
}

function AlertDialogOverlay() {
  return null
}

function AlertDialogContent({
  className,
  size = 'default',
  children,
}: {
  className?: string
  size?: 'default' | 'sm'
  children?: React.ReactNode
}) {
  return (
    <HeroAlertDialog.Backdrop variant="opaque">
      {/* Size lives on the Container (it feeds the dialog slot classes). */}
      <HeroAlertDialog.Container size={size === 'sm' ? 'xs' : 'sm'}>
        <HeroAlertDialog.Dialog
          data-size={size}
          className={cn(
            'group/alert-dialog-content gap-4 rounded-[4px] border border-border bg-card p-5 shadow-[0_16px_40px_-12px_rgba(17,19,21,0.22)]',
            className,
          )}
        >
          {children}
        </HeroAlertDialog.Dialog>
      </HeroAlertDialog.Container>
    </HeroAlertDialog.Backdrop>
  )
}

function AlertDialogHeader({
  className,
  ...props
}: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-dialog-header"
      className={cn(
        'grid grid-rows-[auto_1fr] place-items-center gap-1.5 text-center has-data-[slot=alert-dialog-media]:grid-rows-[auto_auto_1fr] has-data-[slot=alert-dialog-media]:gap-x-4 sm:group-data-[size=default]/alert-dialog-content:place-items-start sm:group-data-[size=default]/alert-dialog-content:text-left sm:group-data-[size=default]/alert-dialog-content:has-data-[slot=alert-dialog-media]:grid-rows-[auto_1fr]',
        className,
      )}
      {...props}
    />
  )
}

function AlertDialogFooter({
  className,
  ...props
}: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-dialog-footer"
      className={cn(
        '-mx-5 -mb-5 flex flex-col-reverse gap-2 border-t border-separator bg-secondary/50 p-4 group-data-[size=sm]/alert-dialog-content:grid group-data-[size=sm]/alert-dialog-content:grid-cols-2 sm:flex-row sm:justify-end',
        className,
      )}
      {...props}
    />
  )
}

function AlertDialogMedia({
  className,
  ...props
}: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="alert-dialog-media"
      className={cn(
        'mb-2 inline-flex size-10 items-center justify-center rounded-[4px] border border-border bg-secondary text-foreground sm:group-data-[size=default]/alert-dialog-content:row-span-2 *:[svg:not([class*="size-"])]:size-5',
        className,
      )}
      {...props}
    />
  )
}

function AlertDialogTitle({
  className,
  ...props
}: React.ComponentProps<'div'>) {
  return (
    <HeroAlertDialog.Heading
      className={cn(
        'font-sans text-base leading-snug font-semibold tracking-tight text-foreground sm:group-data-[size=default]/alert-dialog-content:group-has-data-[slot=alert-dialog-media]/alert-dialog-content:col-start-2',
        className,
      )}
      {...props}
    />
  )
}

function AlertDialogDescription({
  className,
  ...props
}: React.ComponentProps<'div'>) {
  return (
    <p
      data-slot="alert-dialog-description"
      className={cn(
        'text-sm text-balance text-muted-foreground md:text-pretty *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground',
        className,
      )}
      {...props}
    />
  )
}

function AlertDialogAction({
  className,
  variant = 'default',
  size = 'default',
  onClick,
  ...props
}: React.ComponentProps<typeof Button>) {
  const close = React.useContext(AlertDialogCloseContext)
  return (
    <Button
      type={props.type ?? 'button'}
      variant={variant}
      size={size}
      className={className}
      onClick={(event) => {
        onClick?.(event)
        if (!event.defaultPrevented) close()
      }}
      {...props}
    />
  )
}

function AlertDialogCancel({
  className,
  variant = 'outline',
  size = 'default',
  onClick,
  ...props
}: React.ComponentProps<typeof Button>) {
  const close = React.useContext(AlertDialogCloseContext)
  return (
    <Button
      type={props.type ?? 'button'}
      variant={variant}
      size={size}
      className={className}
      onClick={(event) => {
        onClick?.(event)
        if (!event.defaultPrevented) close()
      }}
      {...props}
    />
  )
}

export {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogOverlay,
  AlertDialogPortal,
  AlertDialogTitle,
  AlertDialogTrigger,
}
