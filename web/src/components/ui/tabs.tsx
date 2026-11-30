import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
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

const TabsVariantContext = React.createContext<
  (variant: 'default' | 'line') => void
>(() => {})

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

  return (
    <TabsVariantContext.Provider value={setVariant}>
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

// Kept for API compatibility (no imports outside ui/).
const tabsListVariants = cva(
  'group/tabs-list inline-flex w-fit items-center justify-center rounded-lg p-[3px] text-muted-foreground group-data-horizontal/tabs:h-8 group-data-vertical/tabs:h-fit group-data-vertical/tabs:flex-col data-[variant=line]:rounded-none',
  {
    variants: {
      variant: {
        default: 'bg-default',
        line: 'gap-1 bg-transparent',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  },
)

function TabsList({
  className,
  variant = 'default',
  children,
}: React.ComponentProps<'div'> & VariantProps<typeof tabsListVariants>) {
  const setVariant = React.useContext(TabsVariantContext)
  React.useLayoutEffect(() => {
    setVariant(variant ?? 'default')
    return () => setVariant('default')
  }, [variant, setVariant])

  return (
    <HeroTabs.ListContainer className={className}>
      <HeroTabs.List>{children}</HeroTabs.List>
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
  return (
    <HeroTabs.Tab
      id={value}
      isDisabled={disabled}
      // shadcn TabsTrigger is inline-flex with a gap between icon/text/badge;
      // HeroUI's Tab has no gap, so children butt together (Queue icon touched
      // the "Q" in Music). Restore the gap here for all adapter consumers.
      className={cn('inline-flex items-center gap-1.5', className)}
    >
      {/* Per HeroUI v3 docs, the Indicator lives INSIDE each Tab (it reads
          isSelected from the Tab's SelectionIndicatorContext). As a direct
          child of List it throws: <SharedElement> needs the TabList's
          SharedElementTransition scope AND the Tab's selection context. */}
      <HeroTabs.Indicator />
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
      className={cn('flex-1 text-sm outline-none', className)}
      {...props}
    >
      {children}
    </HeroTabs.Panel>
  )
}

export { Tabs, TabsList, TabsTrigger, TabsContent, tabsListVariants }
