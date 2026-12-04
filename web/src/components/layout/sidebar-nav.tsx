import { Link, NavLink, useLocation } from 'react-router-dom'
import { CircleHelpIcon } from 'lucide-react'

import { useLiveSummary, type LiveSummary } from '@/api/live-summary'
import { useSession, type SessionAccount, type SessionData } from '@/api/session'
import { Avatar, AvatarBadge, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { useDocumentHidden } from '@/hooks/use-document-hidden'
import { NAV_GROUPS, NAV_ITEMS } from './nav-config'
import { cn } from '@/lib/utils'

const navLinkBase = cn(
  'group relative flex items-center gap-2.5 rounded-[3px] px-2.5 py-2 text-[13px] font-medium text-foreground/75 transition-colors duration-150 md:py-1.5',
  'hover:bg-card/80 hover:text-foreground',
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
  'aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground aria-[current=page]:hover:bg-primary aria-[current=page]:hover:text-primary-foreground',
)

const collapsedLinkClass = cn(navLinkBase, 'justify-center px-0 py-2')

function getLiveIndicatorColor(path: string, summary: LiveSummary | undefined): string | null {
  if (!summary) return null
  if (path === '/stream' && summary.stream.isRunning) return 'bg-status-online'
  if (path === '/music') {
    if (summary.music.isPlaying) return 'bg-status-online'
    if (summary.music.paused || summary.music.isConnectedToVoice) return 'bg-status-idle'
  }
  if (path === '/afk' && summary.afk.isOn) return 'bg-status-idle'
  if (path === '/quest' && summary.quest.isRunning) return 'bg-info'
  return null
}

function getLiveStatusLabel(path: string, summary: LiveSummary | undefined): string | null {
  if (!summary) return null
  if (path === '/stream' && summary.stream.isRunning) return 'Live'
  if (path === '/music') {
    if (summary.music.isPlaying) return 'Playing'
    if (summary.music.paused) return 'Paused'
    if (summary.music.isConnectedToVoice) return 'Connected'
  }
  if (path === '/afk' && summary.afk.isOn) return 'Active'
  if (path === '/quest' && summary.quest.isRunning) return 'Running'
  return null
}

function NavLiveBadge({
  path,
  summary,
  collapsed,
}: {
  path: string
  summary: LiveSummary | undefined
  collapsed: boolean
}) {
  if (!summary) return null

  if (collapsed) {
    const dotColor = getLiveIndicatorColor(path, summary)
    if (!dotColor) return null
    return (
      <span
        aria-hidden="true"
        className={cn(
          'absolute top-1.5 right-1.5 size-2 rounded-[1px] ring-2 ring-sidebar',
          dotColor,
        )}
      />
    )
  }

  if (path === '/stream' && summary.stream.isRunning) {
    return (
      <span className="ml-auto inline-flex items-center gap-1 rounded-[3px] bg-success px-1.5 py-0.5 text-xs leading-none font-medium text-success-foreground">
        <span className="size-1.5 animate-pulse rounded-[1px] bg-current" aria-hidden="true" />
        LIVE
      </span>
    )
  }

  if (path === '/music') {
    if (summary.music.isPlaying) {
      return (
        <span
          className="ml-auto size-2 shrink-0 rounded-[1px] bg-status-online"
          title={summary.music.title ? `Playing: ${summary.music.title}` : 'Music playing'}
          aria-label="Music playing"
        />
      )
    }
    if (summary.music.paused || summary.music.isConnectedToVoice) {
      return (
        <span
          className="ml-auto size-2 shrink-0 rounded-[1px] bg-status-idle"
          title={summary.music.paused ? 'Music paused' : 'Connected to voice'}
          aria-label={summary.music.paused ? 'Music paused' : 'Connected to voice'}
        />
      )
    }
  }

  if (path === '/afk' && summary.afk.isOn) {
    return (
      <span className="ml-auto rounded-[3px] border border-warning/35 bg-warning/15 px-1.5 py-0.5 text-xs leading-none font-medium text-warning-text group-aria-[current=page]:border-transparent group-aria-[current=page]:bg-warning group-aria-[current=page]:text-warning-foreground">
        ON
      </span>
    )
  }

  if (path === '/quest' && summary.quest.isRunning) {
    return (
      <span
        className="ml-auto size-2 shrink-0 animate-pulse rounded-[1px] bg-info"
        title="Quest runner active"
        aria-label="Quest runner active"
      />
    )
  }

  return null
}

interface SidebarNavProps {
  /** Called after a navigation so the mobile drawer can close itself. */
  onNavigate?: () => void
  /** Compact icon-rail presentation for desktop collapsed sidebar. */
  collapsed?: boolean
}

export function SidebarNav({ onNavigate, collapsed = false }: SidebarNavProps) {
  const location = useLocation()
  const hidden = useDocumentHidden()
  const { data: session } = useSession()
  const activeAccount =
    session?.status === 'authenticated' ? session.data.activeAccount : null
  const { data: summary } = useLiveSummary(hidden, activeAccount)

  const coreItems = NAV_ITEMS.filter((item) => !item.group)
  const itemLinkClass = collapsed ? collapsedLinkClass : navLinkBase

  const isCommandsActive =
    location.pathname === '/commands' ||
    (location.pathname.startsWith('/commands/') &&
      !location.pathname.startsWith('/commands/rpc'))

  return (
    <nav aria-label="Main">
      {!collapsed && (
        <div
          aria-hidden="true"
          className="mb-1.5 px-2.5 text-xs font-semibold text-muted-foreground"
        >
          Core
        </div>
      )}
      <ul className="space-y-0.5">
        {coreItems.map((item) => {
          const isCommands = item.path === '/commands'
          return (
            <li key={item.path}>
              {isCommands ? (
                <Link
                  to={item.path}
                  aria-current={isCommandsActive ? 'page' : undefined}
                  className={itemLinkClass}
                  title={collapsed ? item.title : undefined}
                  aria-label={collapsed ? item.title : undefined}
                  onClick={onNavigate}
                >
                  <item.icon aria-hidden="true" className="size-4 shrink-0" />
                  {!collapsed && <span className="truncate">{item.title}</span>}
                </Link>
              ) : (
                <NavLink
                  to={item.path}
                  end={item.path === '/'}
                  className={itemLinkClass}
                  title={collapsed ? item.title : undefined}
                  aria-label={collapsed ? item.title : undefined}
                  onClick={onNavigate}
                >
                  <item.icon aria-hidden="true" className="size-4 shrink-0" />
                  {!collapsed && <span className="truncate">{item.title}</span>}
                </NavLink>
              )}
            </li>
          )
        })}

        {NAV_GROUPS.map(
          (group) =>
            group.items.length > 0 && (
              <li key={group.id} className={collapsed ? 'pt-2.5' : 'pt-4'}>
                {collapsed ? (
                  <div
                    aria-hidden="true"
                    className="mx-1.5 mb-2.5 border-t border-border"
                  />
                ) : (
                  <div
                    aria-hidden="true"
                    className="mb-1.5 px-2.5 text-xs font-semibold text-muted-foreground"
                  >
                    {group.label}
                  </div>
                )}
                <ul className="space-y-0.5">
                  {group.items.map((item) => {
                    const liveStatus = getLiveStatusLabel(item.path, summary)
                    const collapsedLabel = liveStatus
                      ? `${item.title} — ${liveStatus}`
                      : item.title
                    return (
                      <li key={item.path}>
                        <NavLink
                          to={item.path}
                          end={item.path === '/'}
                          className={itemLinkClass}
                          title={collapsed ? collapsedLabel : undefined}
                          aria-label={collapsed ? collapsedLabel : undefined}
                          onClick={onNavigate}
                        >
                          <item.icon aria-hidden="true" className="size-4 shrink-0" />
                          {!collapsed && <span className="truncate">{item.title}</span>}
                          <NavLiveBadge
                            path={item.path}
                            summary={summary}
                            collapsed={collapsed}
                          />
                        </NavLink>
                      </li>
                    )
                  })}
                </ul>
              </li>
            ),
        )}
      </ul>
    </nav>
  )
}

function BunnyMarkIcon() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 32 32"
      className="size-4.5 shrink-0"
      fill="none"
    >
      <ellipse
        cx="12.3"
        cy="10.8"
        rx="2.3"
        ry="6.1"
        transform="rotate(-8 12.3 10.8)"
        fill="currentColor"
      />
      <ellipse
        cx="19.7"
        cy="10.8"
        rx="2.3"
        ry="6.1"
        transform="rotate(8 19.7 10.8)"
        fill="currentColor"
      />
      <ellipse cx="16" cy="20" rx="7.4" ry="6" fill="currentColor" />
      <circle cx="13.5" cy="19.6" r="1.15" className="fill-primary" />
      <circle cx="18.5" cy="19.6" r="1.15" className="fill-primary" />
    </svg>
  )
}

export function BrandMark({ collapsed = false }: { collapsed?: boolean }) {
  if (collapsed) {
    return (
      <span
        className="flex size-7 shrink-0 items-center justify-center rounded-[3px] bg-primary text-primary-foreground select-none"
        title="bunnyjellycat Dashboard"
      >
        <BunnyMarkIcon />
      </span>
    )
  }

  return (
    <div className="flex min-w-0 items-center gap-2 select-none">
      <span className="flex size-7 shrink-0 items-center justify-center rounded-[3px] bg-primary text-primary-foreground">
        <BunnyMarkIcon />
      </span>
      <span className="truncate text-sm leading-none font-bold tracking-tight text-foreground">
        bunnyjellycat
      </span>
    </div>
  )
}

function findActiveAccount(session: SessionData): SessionAccount | null {
  if (session.activeAccount !== null) {
    const match = session.accounts.find((account) => account.index === session.activeAccount)
    if (match) return match
  }
  return session.accounts[0] ?? null
}

function statusDotClass(status: string | null | undefined, ready: boolean): string {
  if (!ready) return 'bg-status-offline'
  switch ((status ?? '').toLowerCase()) {
    case 'online':
      return 'bg-status-online'
    case 'idle':
      return 'bg-status-idle'
    case 'dnd':
      return 'bg-status-dnd'
    default:
      return 'bg-status-offline'
  }
}

interface SidebarFooterProps {
  collapsed?: boolean
  onOpenHelp?: () => void
}

export function SidebarFooter({ collapsed = false, onOpenHelp }: SidebarFooterProps) {
  const { data: sessionState } = useSession()
  if (sessionState?.status !== 'authenticated') return null

  const session = sessionState.data
  const active = findActiveAccount(session)
  const displayName = active?.username ?? session.username
  const displayAvatar = active?.avatarUrl ?? session.avatarUrl
  const displayStatus = session.status ?? active?.status ?? 'online'
  const displayReady = active ? active.ready : true
  const totalCount = session.accounts.length
  const readyCount = session.accounts.filter((account) => account.ready).length
  const statusSummary =
    totalCount > 1
      ? `${readyCount}/${totalCount} online`
      : displayReady
        ? 'Connected'
        : 'Offline'

  const helpButton = onOpenHelp ? (
    <button
      type="button"
      onClick={onOpenHelp}
      aria-label="Keyboard shortcuts and help"
      title="Shortcuts & help (?)"
      className="inline-flex size-7 shrink-0 items-center justify-center rounded-[3px] border border-transparent text-muted-foreground transition-colors duration-150 hover:border-border hover:bg-card hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <CircleHelpIcon aria-hidden="true" className="size-4" />
    </button>
  ) : null

  if (collapsed) {
    return (
      <div className="flex shrink-0 flex-col items-center gap-2 border-t border-border bg-sidebar px-2 py-2.5">
        {helpButton}
        <div
          className="relative inline-flex shrink-0"
          title={`${displayName} · ${statusSummary}`}
        >
          <Avatar size="sm" className="size-7 rounded-[3px] border border-border">
            {displayAvatar && <AvatarImage src={displayAvatar} alt={displayName} />}
            <AvatarFallback className="rounded-[3px] bg-card font-mono text-xs font-semibold text-foreground">
              {displayName.slice(0, 2).toUpperCase()}
            </AvatarFallback>
          </Avatar>
          <AvatarBadge
            aria-hidden="true"
            className={cn(
              'size-2 rounded-[1px] ring-2 ring-sidebar',
              statusDotClass(displayStatus, displayReady),
            )}
          />
        </div>
      </div>
    )
  }

  return (
    <div className="flex shrink-0 items-center gap-2.5 border-t border-border bg-sidebar px-3 py-2.5">
      <div className="relative inline-flex shrink-0">
        <Avatar size="sm" className="size-7 rounded-[3px] border border-border">
          {displayAvatar && <AvatarImage src={displayAvatar} alt={displayName} />}
          <AvatarFallback className="rounded-[3px] bg-card font-mono text-xs font-semibold text-foreground">
            {displayName.slice(0, 2).toUpperCase()}
          </AvatarFallback>
        </Avatar>
        <AvatarBadge
          aria-hidden="true"
          className={cn(
            'size-2 rounded-[1px] ring-2 ring-sidebar',
            statusDotClass(displayStatus, displayReady),
          )}
        />
      </div>
      <div className="min-w-0 flex-1">
        <div className="truncate text-xs font-semibold text-foreground">{displayName}</div>
        <div className="flex items-center gap-1.5 font-mono text-xs text-muted-foreground tabular-nums">
          <span
            aria-hidden="true"
            className={cn(
              'inline-block size-1.5 rounded-[1px]',
              readyCount > 0 || (totalCount === 0 && displayReady)
                ? 'bg-status-online'
                : 'bg-status-offline',
            )}
          />
          <span className="truncate">{statusSummary}</span>
        </div>
      </div>
      {helpButton}
    </div>
  )
}
