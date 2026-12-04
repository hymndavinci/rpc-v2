import { Link, useLocation } from 'react-router-dom'
import { MenuIcon, MoonIcon, SearchIcon, SunIcon } from 'lucide-react'

import { useSession } from '@/api/session'
import { toggleThemeAction, useTheme } from '@/hooks/use-theme'
import { AccountSwitcher } from './account-switcher'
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
    activeNav.path !== '/commands' &&
    activeNav.group === undefined

  return (
    <header className="sticky top-0 z-20 h-14 border-b border-border bg-card">
      <div className="mx-auto flex h-full w-full max-w-7xl items-center gap-2 px-3 sm:gap-3 sm:px-4 md:px-6 lg:px-8">
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          className="shrink-0 md:hidden"
          aria-label="Open navigation"
          onClick={onOpenNav}
        >
          <MenuIcon aria-hidden="true" />
        </Button>

        <div className="flex min-w-0 items-center">
          {isCommandChild ? (
            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm">
              <Link
                to="/commands"
                className="hidden shrink-0 rounded-[3px] font-medium text-muted-foreground transition-colors duration-150 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:inline"
              >
                Commands
              </Link>
              <span aria-hidden="true" className="hidden text-muted-foreground/60 sm:inline">
                /
              </span>
              <span className="truncate font-semibold text-foreground">
                {title}
              </span>
            </nav>
          ) : (
            <span className="truncate text-sm font-semibold text-foreground">
              {title}
            </span>
          )}
        </div>

        <div className="ml-auto flex shrink-0 items-center gap-1.5 sm:gap-2">
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label="Search commands"
            onClick={onOpenPalette}
            className="sm:hidden"
          >
            <SearchIcon aria-hidden="true" />
          </Button>
          <button
            type="button"
            aria-label="Search commands"
            onClick={onOpenPalette}
            className="hidden h-8 w-52 items-center justify-start gap-2 rounded-[3px] border border-border bg-background px-2.5 text-xs text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:flex lg:w-64"
          >
            <SearchIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="flex-1 truncate text-left">Search commands...</span>
            <kbd className="shrink-0 rounded-[2px] border border-border bg-card px-1.5 py-0.5 font-mono text-xs leading-none text-muted-foreground">
              {IS_MAC ? '⌘K' : 'Ctrl+K'}
            </kbd>
          </button>
          <TopbarActions />
        </div>
      </div>
    </header>
  )
}

function TopbarActions() {
  const { data: session } = useSession()
  const theme = useTheme()

  const themeToggle = (
    <Button
      type="button"
      variant="outline"
      size="icon-sm"
      aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
      title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
      onClick={toggleThemeAction}
    >
      {theme === 'dark' ? (
        <SunIcon aria-hidden="true" className="size-4" />
      ) : (
        <MoonIcon aria-hidden="true" className="size-4" />
      )}
    </Button>
  )

  if (session?.status !== 'authenticated') {
    return themeToggle
  }

  return (
    <>
      <AccountSwitcher session={session.data} />
      {themeToggle}
    </>
  )
}
