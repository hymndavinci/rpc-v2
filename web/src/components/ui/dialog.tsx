import * as React from 'react'
import { Modal as HeroModal, useOverlayState } from '@heroui/react'

import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'

/*
 * shadcn-compatible Dialog backed by HeroUI v3 Modal.
 * - Root state via useOverlayState (controlled `open` + `onOpenChange`, or
 *   uncontrolled with a Trigger). React Aria's DialogTrigger requires a
 *   trigger child, so when no DialogTrigger is present a hidden trigger is
 *   injected (5 of the 7 feature dialogs are trigger-less and controlled).
 * - DialogContent renders Backdrop (opaque — no blur) > Container
 *   (scroll="outside" so tall content scrolls instead of clipping) > Dialog
 *   with p-5 + gap-4, reproducing the content box so DialogFooter's
 *   -mx-5/-mb-5 bleed still lands cleanly on the dialog edges.
 * - Header/Footer/Description stay plain divs with the old shadcn classes
 *   (HeroUI's Header/Body/Footer sibling margins would double-space with
 *   gap-4); Title maps to Modal.Heading for the accessible name.
 */

const DialogCloseContext = React.createContext<() => void>(() => {})

function Dialog({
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
    (child) => React.isValidElement(child) && child.type === DialogTrigger,
  )

  return (
    <DialogCloseContext.Provider value={state.close}>
      <HeroModal state={state}>
        {!hasTrigger && (
          <HeroModal.Trigger>
            <span className="hidden" aria-hidden="true" />
          </HeroModal.Trigger>
        )}
        {children}
      </HeroModal>
    </DialogCloseContext.Provider>
  )
}

function DialogTrigger({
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
    return <HeroModal.Trigger className={className}>{children}</HeroModal.Trigger>
  }
  return (
    <HeroModal.Trigger className={className}>
      <Button type="button">{children}</Button>
    </HeroModal.Trigger>
  )
}

function DialogPortal({ children }: { children?: React.ReactNode }) {
  return <>{children}</>
}

function DialogClose({
  asChild = false,
  onClick,
  children,
  ...props
}: React.ComponentProps<typeof Button>) {
  const close = React.useContext(DialogCloseContext)
  const handleClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    onClick?.(event)
    // Match Radix: a preventDefault()ed click keeps the dialog open.
    if (!event.defaultPrevented) close()
  }

  if (asChild && React.isValidElement(children)) {
    const child = children as React.ReactElement<{
      onClick?: (event: React.MouseEvent<HTMLButtonElement>) => void
    }>
    const childOnClick = child.props.onClick
    return React.cloneElement(child, {
      onClick: (event: React.MouseEvent<HTMLButtonElement>) => {
        childOnClick?.(event)
        if (!event.defaultPrevented) close()
      },
    })
  }

  return (
    <Button type={props.type ?? 'button'} onClick={handleClick} {...props}>
      {children}
    </Button>
  )
}

function DialogOverlay() {
  return null
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
}: {
  className?: string
  children?: React.ReactNode
  showCloseButton?: boolean
}) {
  return (
    <HeroModal.Backdrop variant="opaque">
      <HeroModal.Container scroll="outside" size="sm">
        <HeroModal.Dialog
          className={cn(
            'gap-4 rounded-[4px] border border-border bg-card p-5 shadow-[0_16px_40px_-12px_rgba(17,19,21,0.22)]',
            className,
          )}
        >
          {children}
          {showCloseButton && (
            <HeroModal.CloseTrigger className="rounded-[3px] border border-transparent text-muted-foreground transition-colors duration-150 hover:border-border hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" />
          )}
        </HeroModal.Dialog>
      </HeroModal.Container>
    </HeroModal.Backdrop>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="dialog-header"
      className={cn('flex flex-col gap-2', className)}
      {...props}
    />
  )
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<'div'> & { showCloseButton?: boolean }) {
  const close = React.useContext(DialogCloseContext)
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        '-mx-5 -mb-5 flex flex-col-reverse gap-2 border-t border-separator bg-secondary/50 p-4 sm:flex-row sm:justify-end',
        className,
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <Button type="button" variant="outline" onClick={close}>
          Close
        </Button>
      )}
    </div>
  )
}

function DialogTitle({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <HeroModal.Heading
      className={cn(
        'font-sans text-base leading-snug font-semibold tracking-tight text-foreground',
        className,
      )}
      {...props}
    />
  )
}

function DialogDescription({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <p
      data-slot="dialog-description"
      className={cn(
        'text-sm text-muted-foreground *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground',
        className,
      )}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
