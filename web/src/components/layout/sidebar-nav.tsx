import { useId, useState } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { ChevronRightIcon } from 'lucide-react'

import { useLiveSummary, type LiveSummary } from '@/api/live-summary'
import { useSession } from '@/api/session'
import { useDocumentHidden } from '@/hooks/use-document-hidden'
import { NAV_GROUPS, NAV_ITEMS } from './nav-config'
import { cn } from '@/lib/utils'

const COMMANDS_OPEN_STORAGE_KEY = 'hymn_nav_commands_open'

const linkClass = cn(
  'relative flex items-center gap-2 rounded-md px-2 py-2.5 md:py-1.5 text-[13px] font-medium outline-none transition-colors duration-120',
  'text-sidebar-foreground/70 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:bg-sidebar-accent focus-visible:text-sidebar-accent-foreground',
  'aria-[current=page]:bg-sidebar-accent aria-[current=page]:font-semibold aria-[current=page]:text-sidebar-accent-foreground',
  'before:absolute before:inset-y-1.5 before:left-0 before:w-0.5 before:rounded-full before:bg-transparent aria-[current=page]:before:bg-primary',
  '[&[aria-current=page]>svg]:text-primary',
)

const childLinkClass = cn(
  linkClass,
  'py-2 md:py-1 pl-7 text-xs font-normal',
)

function readStoredCommandsOpen(fallback: boolean): boolean {
  try {
    const raw = localStorage.getItem(COMMANDS_OPEN_STORAGE_KEY)
    if (raw === '1' || raw === 'true') return true
    if (raw === '0' || raw === 'false') return false
    return fallback
  } catch {
    return fallback
  }
}

function writeStoredCommandsOpen(open: boolean) {
  try {
    localStorage.setItem(COMMANDS_OPEN_STORAGE_KEY, open ? '1' : '0')
  } catch {
    // storage unavailable
  }
}

function NavLiveBadge({ path, summary }: { path: string; summary: LiveSummary | undefined }) {
  if (!summary) return null

  if (path === '/stream' && summary.stream.isRunning) {
    return (
      <span className="ml-auto inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] leading-none font-semibold tracking-wide text-emerald-500">
        <span className="size-1.5 animate-pulse rounded-full bg-emerald-500" aria-hidden="true" />
        LIVE
      </span>
    )
  }

  if (path === '/music') {
    if (summary.music.isPlaying) {
      return (
        <span
          className="ml-auto size-2 shrink-0 rounded-full bg-emerald-500"
          title={summary.music.title ? `Playing: ${summary.music.title}` : 'Music playing'}
          aria-label="Music playing"
        />
      )
    }
    if (summary.music.paused || summary.music.isConnectedToVoice) {
      return (
        <span
          className="ml-auto size-2 shrink-0 rounded-full bg-amber-500"
          title={summary.music.paused ? 'Music paused' : 'Connected to voice'}
          aria-label={summary.music.paused ? 'Music paused' : 'Connected to voice'}
        />
      )
    }
  }

  if (path === '/afk' && summary.afk.isOn) {
    return (
      <span className="ml-auto rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] leading-none font-semibold tracking-wide text-amber-500">
        ON
      </span>
    )
  }

  if (path === '/quest' && summary.quest.isRunning) {
    return (
      <span
        className="ml-auto size-2 shrink-0 animate-pulse rounded-full bg-primary"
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
}

export function SidebarNav({ onNavigate }: SidebarNavProps) {
  // The nav renders twice (desktop sidebar + mobile drawer), so the group
  // id must be unique per instance.
  const commandsGroupId = useId()
  const location = useLocation()
  const commandsActive = location.pathname.startsWith('/commands')
  const [commandsOpen, setCommandsOpen] = useState<boolean>(() =>
    readStoredCommandsOpen(commandsActive),
  )

  const hidden = useDocumentHidden()
  const { data: session } = useSession()
  const activeAccount =
    session?.status === 'authenticated' ? session.data.activeAccount : null
  const { data: summary } = useLiveSummary(hidden, activeAccount)

  const toggleCommands = () => {
    setCommandsOpen((prev) => {
      const next = !prev
      writeStoredCommandsOpen(next)
      return next
    })
  }

  const topItems = NAV_ITEMS.filter((item) => !item.group && !item.children)
  const commands = NAV_ITEMS.find((item) => item.children)
  const commandChildren = commands?.children ?? []

  return (
    <nav aria-label="Main">
      <ul className="space-y-0.5">
        {topItems.map((item) => (
          <li key={item.path}>
            <NavLink
              to={item.path}
              end={item.path === '/'}
              className={linkClass}
              onClick={onNavigate}
            >
              <item.icon aria-hidden="true" className="size-4 shrink-0" />
              <span className="truncate">{item.title}</span>
            </NavLink>
          </li>
        ))}

        {commands && (
          <li>
            <div className="flex items-center">
              <NavLink
                to={commands.path}
                end
                className={cn(linkClass, 'flex-1')}
                onClick={onNavigate}
              >
                <commands.icon aria-hidden="true" className="size-4 shrink-0" />
                <span className="truncate">{commands.title}</span>
              </NavLink>
              <button
                type="button"
                aria-label={
                  commandsOpen
                    ? `Collapse ${commands.title} section`
                    : `Expand ${commands.title} section`
                }
                aria-controls={commandsGroupId}
                aria-expanded={commandsOpen}
                onClick={toggleCommands}
                className="mr-1 rounded-md p-1.5 text-sidebar-foreground/60 outline-none transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground focus-visible:ring-2 focus-visible:ring-ring/50"
              >
                <ChevronRightIcon
                  aria-hidden="true"
                  className={cn(
                    'size-3.5 transition-transform duration-150',
                    commandsOpen && 'rotate-90',
                  )}
                />
              </button>
            </div>
            {commandsOpen && (
              <ul id={commandsGroupId} className="mt-1 ml-4 space-y-0.5 border-l border-sidebar-border/70 pl-1">
                {commandChildren.map((child) => (
                  <li key={child.path}>
                    <NavLink
                      to={child.path}
                      className={childLinkClass}
                      onClick={onNavigate}
                    >
                      <child.icon aria-hidden="true" className="size-3.5 shrink-0 opacity-80" />
                      <span className="truncate">{child.title}</span>
                    </NavLink>
                  </li>
                ))}
              </ul>
            )}
          </li>
        )}

        {NAV_GROUPS.map(
          (group) =>
            group.items.length > 0 && (
              <li key={group.id} className="pt-3">
                <div
                  aria-hidden="true"
                  className="px-2.5 pb-1 text-[10px] font-semibold tracking-widest text-sidebar-foreground/50 uppercase"
                >
                  {group.label}
                </div>
                <ul className="space-y-0.5">
                  {group.items.map((item) => (
                    <li key={item.path}>
                      <NavLink
                        to={item.path}
                        end={item.path === '/'}
                        className={linkClass}
                        onClick={onNavigate}
                      >
                        <item.icon aria-hidden="true" className="size-4 shrink-0" />
                        <span className="truncate">{item.title}</span>
                        <NavLiveBadge path={item.path} summary={summary} />
                      </NavLink>
                    </li>
                  ))}
                </ul>
              </li>
            ),
        )}
      </ul>
    </nav>
  )
}

export function BrandMark() {
  return (
    <div className="flex items-center gap-1.5 px-1 select-none">
      <span className="text-sm font-semibold tracking-tight">Hymn</span>
      <span className="rounded bg-primary px-1 py-px text-[10px] leading-none font-semibold text-primary-foreground">
        +
      </span>
      <span className="text-[11px] text-muted-foreground">Dashboard</span>
    </div>
  )
}
