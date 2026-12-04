import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { Modal, toast, useOverlayState } from '@heroui/react'
import {
  CircleDotIcon,
  CircleHelpIcon,
  CoffeeIcon,
  CornerDownLeftIcon,
  LogOutIcon,
  MonitorIcon,
  MoonIcon,
  PauseIcon,
  PlayIcon,
  RadioIcon,
  SearchIcon,
  SkipForwardIcon,
  SquareIcon,
  SunIcon,
  TargetIcon,
  UserRoundIcon,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

import { afkSettingsQueryKey, saveAfk } from '@/api/afk'
import { api } from '@/api/client'
import { latencyQueryKey, type PresenceStatus } from '@/api/home'
import { liveSummaryQueryKey, useLiveSummary } from '@/api/live-summary'
import { musicAction, musicKeys } from '@/api/music'
import { questQueryKey, startAccountQuests, stopAccountQuests } from '@/api/quest'
import { SESSION_QUERY_KEY, useLogout, useSession, useSwitchAccount } from '@/api/session'
import { startStream, stopStream, streamKeys } from '@/api/stream'
import { useDocumentHidden } from '@/hooks/use-document-hidden'
import { setTheme, toggleThemeAction, useTheme } from '@/hooks/use-theme'
import { friendlyErrorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'
import { NAV_ITEMS, type NavItem } from './nav-config'

type CommandSection = 'Pages' | 'Quick Actions' | 'Switch Account' | 'Help & Session'

const SECTION_ORDER: CommandSection[] = [
  'Pages',
  'Quick Actions',
  'Switch Account',
  'Help & Session',
]

interface PaletteCommand {
  id: string
  title: string
  description?: string
  keywords?: string
  icon: LucideIcon
  /** Mono badge or path shown on the right. */
  hint?: string
  section: CommandSection
  run: () => void
}

/**
 * Every nav destination, deduplicated by path with top-level entries taking
 * precedence (so promoted pages like Rich Presence appear once).
 */
const PAGE_ITEMS: NavItem[] = (() => {
  const seen = new Set<string>()
  const result: NavItem[] = []
  for (const item of NAV_ITEMS) {
    if (!seen.has(item.path)) {
      seen.add(item.path)
      result.push(item)
    }
  }
  for (const item of NAV_ITEMS) {
    for (const child of item.children ?? []) {
      if (!seen.has(child.path)) {
        seen.add(child.path)
        result.push(child)
      }
    }
  }
  return result
})()

const PRESENCE_OPTIONS: { status: PresenceStatus; label: string; keywords: string }[] = [
  { status: 'online', label: 'Set presence: Online', keywords: 'status presence green active' },
  { status: 'idle', label: 'Set presence: Idle', keywords: 'status presence yellow away' },
  { status: 'dnd', label: 'Set presence: Do Not Disturb', keywords: 'status presence dnd red busy' },
  { status: 'invisible', label: 'Set presence: Invisible', keywords: 'status presence offline hidden' },
]

interface CommandPaletteProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  onOpenHelp: () => void
}

/**
 * Lightweight shortcut host: keeps Cmd/Ctrl+K always active while only
 * mounting the dialog & its `useLiveSummary` query when `open === true`.
 */
export function CommandPalette({ open, onOpenChange, onOpenHelp }: CommandPaletteProps) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        onOpenChange(!open)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onOpenChange, open])

  if (!open) return null
  return <CommandPaletteDialog onOpenChange={onOpenChange} onOpenHelp={onOpenHelp} />
}

/**
 * Command palette (Cmd/Ctrl+K), mounted only while open so `useLiveSummary`
 * does not poll continuously across every route.
 */
function CommandPaletteDialog({
  onOpenChange,
  onOpenHelp,
}: {
  onOpenChange: (open: boolean) => void
  onOpenHelp: () => void
}) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const hidden = useDocumentHidden()
  const theme = useTheme()
  const { data: sessionState } = useSession()
  const session = sessionState?.status === 'authenticated' ? sessionState.data : null
  const activeAccount = session?.activeAccount ?? null
  const { data: summary } = useLiveSummary(hidden, activeAccount)

  const listboxId = useId()
  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const itemRefs = useRef(new Map<string, HTMLElement>())

  const modalState = useOverlayState({ isOpen: true, onOpenChange })

  const switchAccount = useSwitchAccount()
  const switchMutate = switchAccount.mutate
  const logout = useLogout()
  const logoutMutate = logout.mutate

  const runAsyncAction = useCallback(
    (task: () => Promise<void>, successMessage: string, fallbackError: string) => {
      onOpenChange(false)
      void task()
        .then(() => {
          toast.success(successMessage)
        })
        .catch((error: unknown) => {
          toast.danger(friendlyErrorMessage(error, fallbackError))
        })
    },
    [onOpenChange],
  )

  const commands = useMemo<PaletteCommand[]>(() => {
    const pages: PaletteCommand[] = PAGE_ITEMS.map((item) => ({
      id: `page:${item.path}`,
      title: item.title,
      description: item.description,
      keywords: item.path === '/commands/rpc' ? 'rpc presence status activity' : undefined,
      icon: item.icon,
      hint: item.path,
      section: 'Pages',
      run: () => {
        onOpenChange(false)
        navigate(item.path)
      },
    }))

    const quickActions: PaletteCommand[] = []

    if (session) {
      // Toggle AFK
      const afkOn = summary?.afk.isOn === true
      quickActions.push({
        id: 'quick:afk-toggle',
        title: afkOn ? 'Turn AFK off' : 'Turn AFK on',
        description: afkOn
          ? `Currently AFK${summary?.afk.reason ? `: ${summary.afk.reason}` : ''}`
          : 'Enable AFK auto-reply for the active account',
        keywords: 'afk away toggle status',
        icon: CoffeeIcon,
        hint: afkOn ? 'ON' : 'OFF',
        section: 'Quick Actions',
        run: () =>
          runAsyncAction(
            async () => {
              await saveAfk({
                isOn: !afkOn,
                reason: summary?.afk.reason || 'I am currently AFK.',
                logsEnabled: summary?.afk.logsEnabled ?? false,
              })
              await Promise.all([
                queryClient.invalidateQueries({ queryKey: liveSummaryQueryKey(activeAccount) }),
                queryClient.invalidateQueries({ queryKey: afkSettingsQueryKey(activeAccount) }),
              ])
            },
            afkOn ? 'AFK disabled' : 'AFK enabled',
            'Failed to toggle AFK',
          ),
      })

      // Stream Badge Start / Stop (when configured or running)
      if (summary?.stream.isRunning || summary?.stream.configured) {
        const running = summary.stream.isRunning
        quickActions.push({
          id: 'quick:stream-toggle',
          title: running ? 'Stop Stream Badge' : 'Start Stream Badge',
          description: running
            ? `Currently live${summary.stream.channelName ? ` in #${summary.stream.channelName}` : ''}`
            : 'Start streaming with your saved voice channel preset',
          keywords: 'stream badge live go live camera voice',
          icon: running ? SquareIcon : RadioIcon,
          hint: running ? 'LIVE' : 'IDLE',
          section: 'Quick Actions',
          run: () =>
            runAsyncAction(
              async () => {
                if (running) await stopStream()
                else await startStream()
                await Promise.all([
                  queryClient.invalidateQueries({ queryKey: liveSummaryQueryKey(activeAccount) }),
                  queryClient.invalidateQueries({ queryKey: streamKeys.status(activeAccount) }),
                ])
              },
              running ? 'Stream Badge stopped' : 'Stream Badge started',
              running ? 'Failed to stop stream' : 'Failed to start stream',
            ),
        })
      }

      // Music Play/Pause & Skip (when connected or playing)
      if (
        summary &&
        (summary.music.isConnectedToVoice || summary.music.isPlaying || summary.music.paused)
      ) {
        const guildId = summary.music.activeGuildId
        if (summary.music.isPlaying || summary.music.paused) {
          const isPaused = summary.music.paused
          quickActions.push({
            id: 'quick:music-toggle',
            title: isPaused ? 'Resume Music' : 'Pause Music',
            description: summary.music.title || 'Control current Lavalink track',
            keywords: 'music play pause audio track',
            icon: isPaused ? PlayIcon : PauseIcon,
            hint: isPaused ? 'PAUSED' : 'PLAYING',
            section: 'Quick Actions',
            run: () =>
              runAsyncAction(
                async () => {
                  await musicAction(isPaused ? 'resume' : 'pause', guildId ? { guildId } : {})
                  await Promise.all([
                    queryClient.invalidateQueries({ queryKey: liveSummaryQueryKey(activeAccount) }),
                    queryClient.invalidateQueries({ queryKey: musicKeys.status(activeAccount) }),
                  ])
                },
                isPaused ? 'Music resumed' : 'Music paused',
                'Failed to update music playback',
              ),
          })

          quickActions.push({
            id: 'quick:music-skip',
            title: 'Skip Track',
            description: summary.music.title
              ? `Skip "${summary.music.title}"`
              : 'Skip to the next song in queue',
            keywords: 'music next skip song track',
            icon: SkipForwardIcon,
            section: 'Quick Actions',
            run: () =>
              runAsyncAction(
                async () => {
                  await musicAction('skip', guildId ? { guildId } : {})
                  await Promise.all([
                    queryClient.invalidateQueries({ queryKey: liveSummaryQueryKey(activeAccount) }),
                    queryClient.invalidateQueries({ queryKey: musicKeys.status(activeAccount) }),
                  ])
                },
                'Skipped track',
                'Failed to skip track',
              ),
          })
        }
      }

      // Start / Stop Quests
      const questRunning = summary?.quest.isRunning === true
      quickActions.push({
        id: 'quick:quest-toggle',
        title: questRunning ? 'Stop Quests' : 'Start Quests',
        description: questRunning
          ? 'Stop the active quest runner for this account'
          : 'Auto-enroll and complete available Discord quests',
        keywords: 'quest quests runner start stop',
        icon: TargetIcon,
        hint: questRunning ? 'RUNNING' : 'IDLE',
        section: 'Quick Actions',
        run: () =>
          runAsyncAction(
            async () => {
              if (questRunning) await stopAccountQuests()
              else await startAccountQuests()
              await Promise.all([
                queryClient.invalidateQueries({ queryKey: liveSummaryQueryKey(activeAccount) }),
                queryClient.invalidateQueries({ queryKey: questQueryKey(activeAccount) }),
              ])
            },
            questRunning ? 'Quest runner stopped' : 'Quest runner started',
            questRunning ? 'Failed to stop quests' : 'Failed to start quests',
          ),
      })

      // Set Presence
      for (const option of PRESENCE_OPTIONS) {
        const isCurrent = session.status?.toLowerCase() === option.status
        quickActions.push({
          id: `quick:presence:${option.status}`,
          title: option.label,
          description: `Update Discord presence to ${option.status}`,
          keywords: option.keywords,
          icon: CircleDotIcon,
          hint: isCurrent ? 'ACTIVE' : undefined,
          section: 'Quick Actions',
          run: () =>
            runAsyncAction(
              async () => {
                await api.post('/update-status', {
                  status: option.status,
                  custom_status: session.customStatus ?? '',
                  emoji: session.emoji ?? '',
                })
                await Promise.all([
                  queryClient.invalidateQueries({ queryKey: SESSION_QUERY_KEY }),
                  queryClient.invalidateQueries({ queryKey: latencyQueryKey(activeAccount) }),
                ])
              },
              `Presence set to ${option.status}`,
              'Failed to update presence',
            ),
        })
      }
    }

    // Switch Account
    const accountCommands: PaletteCommand[] = (session?.accounts ?? [])
      .filter((account) => account.index !== activeAccount)
      .map((account) => {
        const accountLabel = `Account ${account.index + 1}`
        return {
          id: `account:switch:${account.index}`,
          title: `Switch to ${account.username}`,
          description: `Switch active selfbot account to ${accountLabel}`,
          keywords: `account ${account.index + 1} switch ${account.isMain ? 'main' : ''}`,
          icon: UserRoundIcon,
          hint: accountLabel,
          section: 'Switch Account' as const,
          run: () => {
            onOpenChange(false)
            switchMutate(account.index)
          },
        }
      })

    // Help & Session
    const helpAndSession: PaletteCommand[] = [
      {
        id: 'action:theme-toggle',
        title: theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme',
        description: theme === 'dark' ? 'Use crisp light Operate palette' : 'Use Vercel dark palette',
        keywords: 'theme dark light mode appearance vercel',
        icon: theme === 'dark' ? SunIcon : MoonIcon,
        section: 'Help & Session',
        run: () => {
          onOpenChange(false)
          toggleThemeAction()
        },
      },
      {
        id: 'action:theme-system',
        title: 'Use system theme',
        description: 'Follow OS light or dark preference automatically',
        keywords: 'theme system auto os dark light',
        icon: MonitorIcon,
        section: 'Help & Session',
        run: () => {
          onOpenChange(false)
          setTheme('system')
        },
      },
      {
        id: 'action:help-shortcuts',
        title: 'Keyboard shortcuts & help',
        description: 'View shortcuts, RPC placeholders, and Stream Badge modes',
        keywords: 'help shortcuts guide keyboard rpc placeholders stream modes ?',
        icon: CircleHelpIcon,
        hint: '?',
        section: 'Help & Session',
        run: () => {
          onOpenChange(false)
          onOpenHelp()
        },
      },
      {
        id: 'action:logout',
        title: 'Log out',
        description: 'End current dashboard session',
        keywords: 'sign out logout exit session',
        icon: LogOutIcon,
        section: 'Help & Session',
        run: () => {
          onOpenChange(false)
          logoutMutate()
        },
      },
    ]

    return [...pages, ...quickActions, ...accountCommands, ...helpAndSession]
  }, [
    activeAccount,
    logoutMutate,
    navigate,
    onOpenChange,
    onOpenHelp,
    queryClient,
    runAsyncAction,
    session,
    summary,
    switchMutate,
    theme,
  ])

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase()
    if (needle === '') return commands
    return commands.filter(
      (command) =>
        command.title.toLowerCase().includes(needle) ||
        (command.description ?? '').toLowerCase().includes(needle) ||
        (command.hint ?? '').toLowerCase().includes(needle) ||
        (command.keywords ?? '').toLowerCase().includes(needle),
    )
  }, [commands, query])

  const grouped = useMemo(
    () =>
      SECTION_ORDER.map((section) => ({
        section,
        items: filtered.filter((command) => command.section === section),
      })).filter((group) => group.items.length > 0),
    [filtered],
  )

  const ordered = useMemo(() => grouped.flatMap((group) => group.items), [grouped])
  const indexById = useMemo(
    () => new Map(ordered.map((command, index) => [command.id, index])),
    [ordered],
  )
  const clampedActiveIndex = ordered.length > 0 ? Math.min(activeIndex, ordered.length - 1) : 0
  const activeCommand = ordered[clampedActiveIndex]

  const getOptionId = (index: number) => `${listboxId}-opt-${index}`
  const activeOptionId = activeCommand ? getOptionId(clampedActiveIndex) : undefined

  useEffect(() => {
    if (!activeCommand) return
    itemRefs.current.get(activeCommand.id)?.scrollIntoView({ block: 'nearest' })
  }, [activeCommand])

  const onInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (ordered.length > 0) {
        setActiveIndex((index) => (Math.min(index, ordered.length - 1) + 1) % ordered.length)
      }
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (ordered.length > 0) {
        setActiveIndex(
          (index) =>
            (Math.min(index, ordered.length - 1) - 1 + ordered.length) % ordered.length,
        )
      }
    } else if (event.key === 'Home') {
      event.preventDefault()
      if (ordered.length > 0) setActiveIndex(0)
    } else if (event.key === 'End') {
      event.preventDefault()
      if (ordered.length > 0) setActiveIndex(ordered.length - 1)
    } else if (event.key === 'Enter') {
      event.preventDefault()
      activeCommand?.run()
    }
  }

  const renderCommand = (command: PaletteCommand) => {
    const index = indexById.get(command.id) ?? 0
    const isActive = index === clampedActiveIndex
    const Icon = command.icon
    return (
      <div
        key={command.id}
        id={getOptionId(index)}
        role="option"
        aria-selected={isActive}
        ref={(element) => {
          if (element) itemRefs.current.set(command.id, element)
          else itemRefs.current.delete(command.id)
        }}
        onClick={command.run}
        onMouseEnter={() => setActiveIndex(index)}
        className={cn(
          'flex cursor-pointer items-center gap-2.5 rounded-[3px] px-2.5 py-2 text-[13px] font-medium transition-colors duration-100 select-none',
          isActive
            ? 'bg-primary text-primary-foreground'
            : 'text-foreground hover:bg-secondary',
        )}
      >
        <Icon
          aria-hidden="true"
          className={cn(
            'size-4 shrink-0',
            isActive ? 'text-primary-foreground' : 'text-muted-foreground',
          )}
        />
        <div className="min-w-0 flex-1">
          <div className="truncate">{command.title}</div>
          {command.description && (
            <div
              className={cn(
                'truncate text-xs font-normal',
                isActive ? 'text-primary-foreground/75' : 'text-muted-foreground',
              )}
            >
              {command.description}
            </div>
          )}
        </div>
        {command.hint && (
          <span
            className={cn(
              'shrink-0 rounded-[3px] border px-1.5 py-0.5 font-mono text-xs leading-none tabular-nums',
              command.hint.startsWith('/')
                ? 'hidden sm:inline-flex'
                : 'max-w-20 truncate sm:max-w-none',
              isActive
                ? 'border-primary-foreground/25 bg-primary-foreground/15 text-primary-foreground'
                : 'border-border bg-secondary text-muted-foreground',
            )}
          >
            {command.hint}
          </span>
        )}
        {isActive && (
          <CornerDownLeftIcon
            aria-hidden="true"
            className="size-3.5 shrink-0 text-primary-foreground"
          />
        )}
      </div>
    )
  }

  return (
    <Modal state={modalState}>
      <Modal.Trigger>
        <span className="hidden" aria-hidden="true" />
      </Modal.Trigger>
      <Modal.Backdrop variant="opaque">
        <Modal.Container placement="top" size="lg" scroll="outside">
          <Modal.Dialog className="gap-0 overflow-hidden rounded-[4px] border border-border bg-card p-0 shadow-[0_16px_40px_-12px_rgba(17,19,21,0.22)]">
            <Modal.Heading className="sr-only">Command palette</Modal.Heading>

            <div className="flex items-center gap-2.5 border-b border-border bg-card px-3.5 focus-within:outline-2 focus-within:-outline-offset-2 focus-within:outline-ring">
              <SearchIcon
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground"
              />
              <input
                autoFocus
                role="combobox"
                aria-expanded="true"
                aria-autocomplete="list"
                aria-controls={listboxId}
                aria-activedescendant={activeOptionId}
                aria-label="Search commands"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value)
                  setActiveIndex(0)
                }}
                onKeyDown={onInputKeyDown}
                placeholder="Search pages, quick actions, accounts, help..."
                autoComplete="off"
                spellCheck={false}
                className="h-11 w-full bg-transparent text-sm text-foreground outline-none placeholder:text-muted-foreground"
              />
              <Kbd>esc</Kbd>
            </div>

            <div className="max-h-[50dvh] overflow-y-auto p-1.5 sm:max-h-[55vh]">
              {ordered.length === 0 ? (
                <p
                  id={listboxId}
                  role="listbox"
                  aria-label="Commands"
                  className="px-2 py-8 text-center text-xs text-muted-foreground"
                >
                  No results for &ldquo;{query}&rdquo;
                </p>
              ) : (
                <div id={listboxId} role="listbox" aria-label="Commands">
                  {grouped.map((group) => {
                    const groupLabelId = `${listboxId}-group-${group.section.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
                    return (
                      <div
                        key={group.section}
                        role="group"
                        aria-labelledby={groupLabelId}
                        className="mb-1 last:mb-0"
                      >
                        <div
                          id={groupLabelId}
                          className="px-2.5 pt-2 pb-1 text-xs font-semibold text-muted-foreground"
                        >
                          {group.section}
                        </div>
                        <div className="space-y-0.5">
                          {group.items.map(renderCommand)}
                        </div>
                      </div>
                    )
                  })}
                </div>
              )}
            </div>

            <div className="hidden items-center gap-4 border-t border-separator bg-background px-3.5 py-2 text-xs text-muted-foreground sm:flex">
              <span className="flex items-center gap-1.5">
                <Kbd>↑↓</Kbd> navigate
              </span>
              <span className="flex items-center gap-1.5">
                <Kbd>↵</Kbd> select
              </span>
              <span className="flex items-center gap-1.5">
                <Kbd>esc</Kbd> close
              </span>
            </div>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </Modal>
  )
}

function Kbd({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="shrink-0 rounded-[2px] border border-border bg-card px-1.5 py-0.5 font-mono text-xs leading-none text-muted-foreground">
      {children}
    </kbd>
  )
}
