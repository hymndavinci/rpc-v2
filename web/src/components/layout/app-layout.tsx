import { useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { Drawer, useOverlayState } from '@heroui/react'

import { SidebarNav, BrandMark } from './sidebar-nav'
import { Topbar } from './topbar'
import { CommandPalette } from './command-palette'
import { PageErrorBoundary } from './page-error-boundary'

/**
 * Private route shell: fixed sidebar on md+ screens, slide-over drawer with
 * the same navigation below md. Content scrolls in the document flow.
 */
export function AppLayout() {
  const [mobileNavOpen, setMobileNavOpen] = useState(false)
  const [paletteOpen, setPaletteOpen] = useState(false)
  const location = useLocation()
  const drawerState = useOverlayState({
    isOpen: mobileNavOpen,
    onOpenChange: setMobileNavOpen,
  })

  const closeMobileNav = () => setMobileNavOpen(false)

  // Reset scroll position when moving between pages.
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [location.pathname])

  return (
    <div className="min-h-svh">
      <a
        href="#main-content"
        className="sr-only rounded-md focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:bg-primary focus:px-3 focus:py-1.5 focus:text-sm focus:font-medium focus:text-primary-foreground"
      >
        Skip to content
      </a>

      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 flex-col border-r border-sidebar-border bg-sidebar md:flex">
        <div className="flex h-12 shrink-0 items-center border-b border-sidebar-border px-4">
          <BrandMark />
        </div>
        <div className="flex-1 overflow-y-auto px-3 py-3">
          <SidebarNav />
        </div>
      </aside>

      <div className="flex min-h-svh flex-col md:pl-60">
        <Topbar
          onOpenNav={() => setMobileNavOpen(true)}
          onOpenPalette={() => setPaletteOpen(true)}
        />
        <main
          id="main-content"
          tabIndex={-1}
          className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 outline-none md:px-6 lg:px-8"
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
            <Drawer.Dialog className="w-72 max-w-[85vw] bg-sidebar p-0">
              <Drawer.CloseTrigger />
              <Drawer.Header className="border-b border-sidebar-border p-4">
                <Drawer.Heading className="sr-only">
                  Site navigation
                </Drawer.Heading>
                <BrandMark />
              </Drawer.Header>
              <Drawer.Body className="mt-0 px-3 py-3">
                {mobileNavOpen && <SidebarNav onNavigate={closeMobileNav} />}
              </Drawer.Body>
            </Drawer.Dialog>
          </Drawer.Content>
        </Drawer.Backdrop>
      </Drawer>

      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} />
    </div>
  )
}
