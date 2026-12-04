import * as React from 'react'
import { Select as HeroSelect, ListBox } from '@heroui/react'

import { cn } from '@/lib/utils'

/*
 * shadcn-compatible Select backed by HeroUI v3 Select (React Aria).
 * Mapping: value -> selectedKey, onValueChange -> onSelectionChange,
 * disabled -> isDisabled. HeroUI takes `placeholder` on the Select root,
 * while shadcn puts it on SelectValue — SelectValue registers it through
 * context (useLayoutEffect, so no placeholder flash).
 * SelectItem -> ListBox.Item (id = value, textValue derived from children
 * for typeahead).
 */

const SelectPlaceholderContext = React.createContext<
  (placeholder: string | undefined) => void
>(() => {})

function getTextContent(node: React.ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  if (Array.isArray(node)) return node.map(getTextContent).join('')
  if (React.isValidElement(node)) {
    const props = node.props as { children?: React.ReactNode }
    return getTextContent(props.children)
  }
  return ''
}

function Select({
  value,
  defaultValue,
  onValueChange,
  disabled,
  required,
  open,
  defaultOpen,
  onOpenChange,
  name,
  children,
}: {
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  disabled?: boolean
  required?: boolean
  open?: boolean
  defaultOpen?: boolean
  onOpenChange?: (open: boolean) => void
  name?: string
  children?: React.ReactNode
}) {
  const [placeholder, setPlaceholder] = React.useState<string | undefined>(
    undefined,
  )

  return (
    <SelectPlaceholderContext.Provider value={setPlaceholder}>
      <HeroSelect
        selectedKey={value === undefined ? undefined : value === '' ? null : value}
        defaultSelectedKey={defaultValue}
        onSelectionChange={
          onValueChange
            ? (key) => {
                if (key != null) onValueChange(String(key))
              }
            : undefined
        }
        isDisabled={disabled}
        isRequired={required}
        isOpen={open}
        defaultOpen={defaultOpen}
        onOpenChange={onOpenChange}
        name={name}
        placeholder={placeholder}
      >
        {children}
      </HeroSelect>
    </SelectPlaceholderContext.Provider>
  )
}

function SelectValue({
  placeholder,
  className,
  children,
}: {
  placeholder?: string
  className?: string
  children?: React.ReactNode
}) {
  const setPlaceholder = React.useContext(SelectPlaceholderContext)
  React.useLayoutEffect(() => {
    setPlaceholder(placeholder)
    return () => setPlaceholder(undefined)
  }, [placeholder, setPlaceholder])
  return (
    <HeroSelect.Value className={cn('truncate text-inherit', className)}>
      {children}
    </HeroSelect.Value>
  )
}

function SelectTrigger({
  className,
  size = 'default',
  children,
  id,
  disabled,
  'aria-label': ariaLabel,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
}: {
  className?: string
  size?: 'sm' | 'default'
  children?: React.ReactNode
  id?: string
  disabled?: boolean
  'aria-label'?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean | 'true' | 'false' | 'grammar' | 'spelling'
}) {
  return (
    <HeroSelect.Trigger
      id={id}
      isDisabled={disabled}
      aria-label={ariaLabel}
      aria-describedby={ariaDescribedBy}
      aria-invalid={ariaInvalid}
      className={cn(
        'rounded-[3px] border border-input bg-card font-sans font-normal text-foreground shadow-none transition-[border-color,background-color] duration-150 focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-offset-0 focus-visible:outline-ring data-[focus-visible=true]:border-ring data-[focus-visible=true]:outline-2 data-[focus-visible=true]:outline-offset-0 data-[focus-visible=true]:outline-ring data-[open=true]:border-ring aria-[invalid=true]:border-destructive',
        size === 'sm' && 'h-8 min-h-8 py-1 text-xs',
        className,
      )}
    >
      {children}
      <HeroSelect.Indicator />
    </HeroSelect.Trigger>
  )
}

function SelectContent({
  className,
  children,
}: {
  className?: string
  children?: React.ReactNode
  // Radix positioning props — HeroUI's Popover positions itself.
  position?: 'item-aligned' | 'popper'
  align?: 'start' | 'center' | 'end'
}) {
  return (
    <HeroSelect.Popover className="max-w-[calc(100vw-2rem)] rounded-[4px] border border-border bg-popover p-1 shadow-[0_8px_24px_-6px_rgba(17,19,21,0.16)]">
      <ListBox className={cn('p-0', className)}>{children}</ListBox>
    </HeroSelect.Popover>
  )
}

function SelectItem({
  className,
  children,
  value,
  disabled,
  textValue,
}: {
  className?: string
  children?: React.ReactNode
  value: string
  disabled?: boolean
  textValue?: string
}) {
  return (
    <ListBox.Item
      id={value}
      textValue={textValue ?? getTextContent(children)}
      isDisabled={disabled}
      className={cn(
        'rounded-[3px] px-2.5 py-1.5 font-sans text-sm font-normal text-foreground transition-colors duration-150 data-[focus-visible=true]:outline-2 data-[focus-visible=true]:outline-offset-[-2px] data-[focus-visible=true]:outline-ring data-[focused=true]:bg-secondary data-[focused=true]:text-foreground data-[hovered=true]:bg-secondary data-[hovered=true]:text-foreground data-[selected=true]:bg-secondary data-[selected=true]:font-semibold data-[selected=true]:text-foreground',
        className,
      )}
    >
      {children}
      <ListBox.ItemIndicator className="text-current" />
    </ListBox.Item>
  )
}

export {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
}
