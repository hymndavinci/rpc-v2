import { Link, useLocation } from 'react-router-dom'
import { MenuIcon, SearchIcon } from 'lucide-react'

import { useSession } from '@/api/session'
import { AccountSwitcher } from './account-switcher'
import { AppearanceMenu } from './appearance-menu'
import { findActiveNav } from './nav-config'
import { Button } from '@/components/ui/button'

interface TopbarProps {
  onOpenNav: () => void
  onOpenPalette: () => void
}

const IS_MAC =
  typeof navigator !== 'undefined' &&
  /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent)

export function Topbar({ onOpenNav, onOpenPalette }: TopbarProps) {
  const location = useLocation()
  const activeNav = findActiveNav(location.pathname)
  const title = activeNav?.title ?? 'Dashboard'
  const isCommandChild =
    location.pathname.startsWith('/commands/') &&
    activeNav !== undefined &&
    activeNav.path !== '/commands'

  return (
    <header className="sticky top-0 z-20 border-b bg-background/80 backdrop-blur-md">
      <div className="mx-auto flex h-12 w-full max-w-7xl items-center gap-2 px-4 md:px-6 lg:px-8">
        <Button
          variant="ghost"
          size="icon"
          className="md:hidden"
          aria-label="Open navigation"
          onClick={onOpenNav}
        >
          <MenuIcon aria-hidden="true" />
        </Button>

        <div className="flex min-w-0 items-center text-[13px] font-medium tracking-tight">
          {isCommandChild ? (
            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5">
              <Link
                to="/commands"
                className="shrink-0 text-muted-foreground transition-colors hover:text-foreground"
              >
                Commands
              </Link>
              <span aria-hidden="true" className="text-muted-foreground/50">
                /
              </span>
              <span className="truncate">{title}</span>
            </nav>
          ) : (
            <span className="truncate">{title}</span>
          )}
        </div>

        <div className="ml-auto flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Search commands"
            onClick={onOpenPalette}
            className="sm:hidden"
          >
            <SearchIcon aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="ghost"
            aria-label="Search commands"
            onClick={onOpenPalette}
            className="mr-1 hidden h-8 w-44 items-center justify-start gap-2 border px-2.5 text-[13px] font-normal text-muted-foreground sm:flex lg:w-56"
          >
            <SearchIcon aria-hidden="true" className="size-3.5 shrink-0" />
            <span className="flex-1 truncate text-left">Search...</span>
            <kbd className="shrink-0 rounded border border-border bg-default px-1 font-mono text-[10px] leading-4 text-muted-foreground">
              {IS_MAC ? '⌘K' : 'Ctrl K'}
            </kbd>
          </Button>
          <TopbarActions />
        </div>
      </div>
    </header>
  )
}

function TopbarActions() {
  const { data: session } = useSession()

  if (session?.status !== 'authenticated') {
    return <AppearanceMenu />
  }

  return (
    <>
      <AccountSwitcher session={session.data} />
      <AppearanceMenu />
    </>
  )
}
