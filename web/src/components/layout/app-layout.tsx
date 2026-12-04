import { useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { PanelLeftCloseIcon, PanelLeftOpenIcon } from 'lucide-react'
import { Drawer, useOverlayState } from '@heroui/react'

import { useSession } from '@/api/session'
import { useLiveEvents } from '@/hooks/use-live-events'
import { cn } from '@/lib/utils'
import { BrandMark, SidebarFooter, SidebarNav } from './sidebar-nav'
import { Topbar } from './topbar'
import { CommandPalette } from './command-palette'
import { OperatorHelpDialog } from './operator-help-dialog'
import { PageErrorBoundary } from './page-error-boundary'

const SIDEBAR_COLLAPSED_KEY = 'bjc_sidebar_collapsed'
const LEGACY_SIDEBAR_COLLAPSED_KEY = 'hymn_sidebar_collapsed'

function readSidebarCollapsed(): boolean {
  try {
    const raw =
      localStorage.getItem(SIDEBAR_COLLAPSED_KEY) ??
      localStorage.getItem(LEGACY_SIDEBAR_COLLAPSED_KEY)
    return raw === '1' || raw === 'true'
  } catch {
    return false
  }
}

function writeSidebarCollapsed(collapsed: boolean) {
  try {
    localStorage.setItem(SIDEBAR_COLLAPSED_KEY, collapsed ? '1' : '0')
  } catch {
    // storage unavailable
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  if (target.isContentEditable) return true
  return Boolean(
    target.closest(
      'input, textarea, select, [contenteditable="true"], [role="textbox"], [role="searchbox"], [role="combobox"], [role="listbox"], [aria-haspopup="listbox"]',
    ),
  )
}

/**
 * Private route shell: fixed collapsible sidebar on md+ screens, slide-over
 * drawer with the same navigation below md. Content scrolls in document flow.
 */
export function AppLayout() {
  const { data: session } = useSession()
  const isAuthenticated = session?.status === 'authenticated'
  const activeAccount = isAuthenticated ? session.data.activeAccount : null
  useLiveEvents(isAuthenticated, activeAccount)

  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [helpOpen, setHelpOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(readSidebarCollapsed)
  const location = useLocation()
  const drawerState = useOverlayState({
    isOpen: mobileNavOpen,
    onOpenChange: setMobileNavOpen,
  })

  const closeMobileNav = () => setMobileNavOpen(false)

  const toggleSidebarCollapsed = () => {
    setSidebarCollapsed((prev) => {
      const next = !prev
      writeSidebarCollapsed(next)
      return next
    })
  }

  // Global `?` shortcut opens the operator reference & shortcuts dialog outside text inputs
  // and never stacks on top of another active dialog.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.isComposing) return
      if (
        event.key === '?' &&
        !event.ctrlKey &&
        !event.metaKey &&
        !event.altKey &&
        !paletteOpen &&
        !isEditableTarget(event.target)
      ) {
        if (
          !helpOpen &&
          document.querySelector('[role="dialog"], [role="alertdialog"], [role="listbox"]')
        ) {
          return
        }
        event.preventDefault()
        setHelpOpen((prev) => !prev)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [paletteOpen, helpOpen])

  // Reset scroll position when moving between pages.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [location.pathname])

  return (
    <div className="min-h-svh">
      <a
        href="#main-content"
        className="sr-only rounded-[3px] focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:border focus:border-border focus:bg-primary focus:px-3 focus:py-1.5 focus:text-xs focus:font-semibold focus:text-primary-foreground focus:outline-2 focus:outline-offset-2 focus:outline-ring"
      >
        Skip to content
      </a>

      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-border bg-sidebar transition-[width] duration-150 md:flex',
          sidebarCollapsed ? 'w-16' : 'w-60',
        )}
      >
        <div
          className={cn(
            'flex h-14 shrink-0 items-center border-b border-border bg-sidebar',
            sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-3.5',
          )}
        >
          {!sidebarCollapsed && <BrandMark />}
          <button
            type="button"
            onClick={toggleSidebarCollapsed}
            aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className="inline-flex size-8 items-center justify-center rounded-[3px] border border-transparent text-muted-foreground transition-colors duration-150 hover:border-border hover:bg-card hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {sidebarCollapsed ? (
              <PanelLeftOpenIcon aria-hidden="true" className="size-4" />
            ) : (
              <PanelLeftCloseIcon aria-hidden="true" className="size-4" />
            )}
          </button>
        </div>

        <div
          className={cn(
            'flex-1 overflow-y-auto py-3',
            sidebarCollapsed ? 'px-2' : 'px-2.5',
          )}
        >
          <SidebarNav collapsed={sidebarCollapsed} />
        </div>

        <SidebarFooter
          collapsed={sidebarCollapsed}
          onOpenHelp={() => setHelpOpen(true)}
        />
      </aside>

      <div
        className={cn(
          'flex min-h-svh flex-col transition-[padding-left] duration-150',
          sidebarCollapsed ? 'md:pl-16' : 'md:pl-60',
        )}
      >
        <Topbar
          onOpenNav={() => setMobileNavOpen(true)}
          onOpenPalette={() => setPaletteOpen(true)}
        />
        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring md:px-6 lg:px-8"
        >
          <PageErrorBoundary key={location.pathname}>
            <Outlet />
          </PageErrorBoundary>
        </main>
      </div>

      <Drawer state={drawerState}>
        <Drawer.Trigger>
          <span className="hidden" aria-hidden="true" />
        </Drawer.Trigger>
        <Drawer.Backdrop variant="opaque">
          <Drawer.Content placement="left">
            <Drawer.Dialog className="flex w-72 max-w-[85vw] flex-col rounded-none border-r border-border bg-sidebar p-0 shadow-xl">
              <Drawer.CloseTrigger className="top-3 right-3 z-10 rounded-[3px] border border-transparent text-muted-foreground transition-colors duration-150 hover:border-border hover:bg-card hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring" />
              <Drawer.Header className="m-0 flex h-14 shrink-0 flex-row items-center justify-start border-b border-border bg-sidebar py-0 pr-12 pl-4">
                <Drawer.Heading className="sr-only">
                  Site navigation
                </Drawer.Heading>
                <BrandMark />
              </Drawer.Header>
              <Drawer.Body className="mt-0 flex-1 overflow-y-auto px-2.5 py-3">
                {mobileNavOpen && <SidebarNav onNavigate={closeMobileNav} />}
              </Drawer.Body>
              <SidebarFooter
                onOpenHelp={() => {
                  setMobileNavOpen(false)
                  setHelpOpen(true)
                }}
              />
            </Drawer.Dialog>
          </Drawer.Content>
        </Drawer.Backdrop>
      </Drawer>

      <CommandPalette
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        onOpenHelp={() => setHelpOpen(true)}
      />

      <OperatorHelpDialog open={helpOpen} onOpenChange={setHelpOpen} />
    </div>
  )
}
