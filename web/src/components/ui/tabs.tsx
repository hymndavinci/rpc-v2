import * as React from 'react'
import { Tabs as HeroTabs } from '@heroui/react'

import { cn } from '@/lib/utils'

/*
 * shadcn-compatible Tabs backed by HeroUI v3 Tabs (React Aria).
 * value -> selectedKey/id, onValueChange -> onSelectionChange.
 * TabsList renders ListContainer + List; each TabsTrigger renders the
 * Indicator INSIDE its Tab (per HeroUI v3 docs — the Indicator reads
 * isSelected from the Tab's SelectionIndicatorContext).
 * className goes on the container (the List stretches via min-w-full and
 * each Tab is w-full, so a w-full TabsList still spans the width).
 * HeroUI takes the list `variant` on the Tabs ROOT, while shadcn puts it on
 * TabsList — TabsList registers it through context (same pattern as the
 * Select placeholder).
 */

const TabsVariantContext = React.createContext<{
  variant: 'default' | 'line'
  setVariant: (variant: 'default' | 'line') => void
}>({
  variant: 'default',
  setVariant: () => {},
})

function Tabs({
  className,
  orientation = 'horizontal',
  value,
  defaultValue,
  onValueChange,
  children,
}: {
  className?: string
  orientation?: 'horizontal' | 'vertical'
  value?: string
  defaultValue?: string
  onValueChange?: (value: string) => void
  children?: React.ReactNode
}) {
  const [variant, setVariant] = React.useState<'default' | 'line'>('default')
  const contextValue = React.useMemo(() => ({ variant, setVariant }), [variant])

  return (
    <TabsVariantContext.Provider value={contextValue}>
      <HeroTabs
        orientation={orientation}
        variant={variant === 'line' ? 'secondary' : 'primary'}
        selectedKey={value}
        defaultSelectedKey={defaultValue}
        onSelectionChange={
          onValueChange ? (key) => onValueChange(String(key)) : undefined
        }
        className={cn('flex gap-2 data-[orientation=horizontal]:flex-col', className)}
      >
        {children}
      </HeroTabs>
    </TabsVariantContext.Provider>
  )
}

function TabsList({
  className,
  variant = 'default',
  children,
}: React.ComponentProps<'div'> & { variant?: 'default' | 'line' }) {
  const { setVariant } = React.useContext(TabsVariantContext)
  React.useLayoutEffect(() => {
    setVariant(variant ?? 'default')
    return () => setVariant('default')
  }, [variant, setVariant])

  return (
    <HeroTabs.ListContainer
      className={cn(
        'min-w-0 max-w-full',
        variant === 'line'
          ? 'rounded-none border-b border-border bg-transparent'
          : 'rounded-[4px] border border-border bg-secondary p-0.5 shadow-none',
        className,
      )}
    >
      <HeroTabs.List className="gap-1 p-0">
        {children}
      </HeroTabs.List>
    </HeroTabs.ListContainer>
  )
}

function TabsTrigger({
  className,
  value,
  disabled,
  children,
}: {
  className?: string
  value: string
  disabled?: boolean
  children?: React.ReactNode
}) {
  const { variant } = React.useContext(TabsVariantContext)

  return (
    <HeroTabs.Tab
      id={value}
      isDisabled={disabled}
      // shadcn TabsTrigger is inline-flex with a gap between icon/text/badge;
      // HeroUI's Tab has no gap, so children butt together (Queue icon touched
      // the "Q" in Music). Restore the gap here for all adapter consumers.
      className={cn(
        'inline-flex shrink-0 items-center gap-1.5 px-2.5 font-sans text-xs font-medium tracking-normal whitespace-nowrap transition-[background-color,color] duration-150 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring data-[focus-visible=true]:outline-2 data-[focus-visible=true]:outline-offset-1 data-[focus-visible=true]:outline-ring sm:px-3',
        variant === 'line'
          ? 'rounded-none text-muted-foreground hover:text-foreground data-[selected=true]:font-semibold data-[selected=true]:text-foreground'
          : 'rounded-[3px] text-muted-foreground hover:text-foreground data-[selected=true]:bg-card data-[selected=true]:font-semibold data-[selected=true]:text-foreground data-[selected=true]:shadow-xs',
        className,
      )}
    >
      {/* Per HeroUI v3 docs, the Indicator lives INSIDE each Tab (it reads
          isSelected from the Tab's SelectionIndicatorContext). As a direct
          child of List it throws: <SharedElement> needs the TabList's
          SharedElementTransition scope AND the Tab's selection context. */}
      <HeroTabs.Indicator
        className={
          variant === 'line'
            ? 'h-[2px] rounded-none bg-foreground shadow-none'
            : 'rounded-[3px] bg-transparent shadow-none'
        }
      />
      {children}
    </HeroTabs.Tab>
  )
}

function TabsContent({
  className,
  value,
  children,
  ...props
}: React.ComponentProps<'div'> & { value: string }) {
  return (
    <HeroTabs.Panel
      id={value}
      className={cn(
        'flex-1 text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
        className,
      )}
      {...props}
    >
      {children}
    </HeroTabs.Panel>
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent }
