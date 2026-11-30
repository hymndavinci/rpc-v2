import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Header, ListBox, Modal, toast, useOverlayState } from '@heroui/react'
import {
  CircleDotIcon,
  CoffeeIcon,
  CornerDownLeftIcon,
  LogOutIcon,
  MonitorIcon,
  MoonIcon,
  PaletteIcon,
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
import { SESSION_QUERY_KEY, useSession } from '@/api/session'
import { startStream, stopStream, streamKeys } from '@/api/stream'
import { setBackgroundAction, useBackground } from '@/hooks/use-background'
import { useDocumentHidden } from '@/hooks/use-document-hidden'
import { setTheme, useThemePreference } from '@/hooks/use-theme'
import { friendlyErrorMessage } from '@/lib/errors'
import { BACKGROUNDS } from '@/lib/theme'
import { cn } from '@/lib/utils'
import { NAV_ITEMS, type NavItem } from './nav-config'

type CommandSection = 'Pages' | 'Quick Actions' | 'Switch Account' | 'Appearance & Session'

const SECTION_ORDER: CommandSection[] = [
  'Pages',
  'Quick Actions',
  'Switch Account',
  'Appearance & Session',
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

/** Every nav destination, flattened: parents first, then their children. */
const PAGE_ITEMS: NavItem[] = NAV_ITEMS.flatMap((item) => [item, ...(item.children ?? [])])

const PRESENCE_OPTIONS: { status: PresenceStatus; label: string; keywords: string }[] = [
  { status: 'online', label: 'Set presence: Online', keywords: 'status presence green active' },
  { status: 'idle', label: 'Set presence: Idle', keywords: 'status presence yellow away' },
  { status: 'dnd', label: 'Set presence: Do Not Disturb', keywords: 'status presence dnd red busy' },
  { status: 'invisible', label: 'Set presence: Invisible', keywords: 'status presence offline hidden' },
]

interface CommandPaletteProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

/**
 * Linear-style command palette (Cmd/Ctrl+K).
 *
 * HeroUI v3 Modal (placement="top") + filter input + ListBox. There is no
 * standalone Dialog export in @heroui/react 3.2.7 — Modal.Dialog is the
 * dialog primitive, the same one the codebase's ui/dialog wrapper uses.
 */
export function CommandPalette({ open, onOpenChange }: CommandPaletteProps) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const themePreference = useThemePreference()
  const background = useBackground()
  const hidden = useDocumentHidden()
  const { data: sessionState } = useSession()
  const session = sessionState?.status === 'authenticated' ? sessionState.data : null
  const activeAccount = session?.activeAccount ?? null
  const { data: summary } = useLiveSummary(hidden, activeAccount)

  const [query, setQuery] = useState('')
  const [activeIndex, setActiveIndex] = useState(0)
  const itemRefs = useRef(new Map<string, HTMLElement>())

  const modalState = useOverlayState({ isOpen: open, onOpenChange })

  const logout = useMutation({
    mutationFn: () => api.post('/api/logout'),
    onSettled: () => {
      queryClient.setQueryData(SESSION_QUERY_KEY, { status: 'unauthenticated' })
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'session' })
      navigate('/login', { replace: true })
    },
    onError: (error: Error) => {
      toast.danger(friendlyErrorMessage(error, 'Logout failed'))
    },
  })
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
      .map((account) => ({
        id: `account:switch:${account.index}`,
        title: `Switch to ${account.username}`,
        description: `Switch active selfbot account to TOKEN_${account.index + 1}`,
        keywords: `account token_${account.index + 1} switch ${account.isMain ? 'main' : ''}`,
        icon: UserRoundIcon,
        hint: `TOKEN_${account.index + 1}`,
        section: 'Switch Account' as const,
        run: () =>
          runAsyncAction(
            async () => {
              await api.post('/switch-account', { index: account.index })
              await queryClient.cancelQueries()
              queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'session' })
              await queryClient.refetchQueries({ queryKey: SESSION_QUERY_KEY })
              await queryClient.invalidateQueries({
                predicate: (q) => q.queryKey[0] !== 'session',
              })
            },
            `Switched to ${account.username}`,
            'Failed to switch account',
          ),
      }))

    // Appearance & Session
    const appearanceAndSession: PaletteCommand[] = [
      {
        id: 'action:theme-light',
        title: 'Theme: Light',
        description: 'Switch interface to light appearance',
        keywords: 'theme light mode appearance',
        icon: SunIcon,
        hint: themePreference === 'light' ? 'ACTIVE' : undefined,
        section: 'Appearance & Session',
        run: () => {
          setTheme('light')
          onOpenChange(false)
        },
      },
      {
        id: 'action:theme-dark',
        title: 'Theme: Dark',
        description: 'Switch interface to dark appearance',
        keywords: 'theme dark mode appearance',
        icon: MoonIcon,
        hint: themePreference === 'dark' ? 'ACTIVE' : undefined,
        section: 'Appearance & Session',
        run: () => {
          setTheme('dark')
          onOpenChange(false)
        },
      },
      {
        id: 'action:theme-system',
        title: 'Theme: System',
        description: 'Follow your operating system light or dark preference',
        keywords: 'theme system auto os appearance',
        icon: MonitorIcon,
        hint: themePreference === 'system' ? 'ACTIVE' : undefined,
        section: 'Appearance & Session',
        run: () => {
          setTheme('system')
          onOpenChange(false)
        },
      },
      ...BACKGROUNDS.map((bg) => ({
        id: `action:bg-${bg.id}`,
        title: `Background: ${bg.label}`,
        description: `Apply ${bg.label.toLowerCase()} canvas pattern`,
        keywords: `background pattern wallpaper ${bg.id} ${bg.label.toLowerCase()}`,
        icon: PaletteIcon,
        hint: background === bg.id ? 'ACTIVE' : undefined,
        section: 'Appearance & Session' as const,
        run: () => {
          setBackgroundAction(bg.id)
          onOpenChange(false)
        },
      })),
      {
        id: 'action:logout',
        title: 'Log out',
        description: 'End current dashboard session',
        keywords: 'sign out logout exit session',
        icon: LogOutIcon,
        section: 'Appearance & Session',
        run: () => {
          onOpenChange(false)
          logoutMutate()
        },
      },
    ]

    return [...pages, ...quickActions, ...accountCommands, ...appearanceAndSession]
  }, [
    activeAccount,
    background,
    logoutMutate,
    navigate,
    onOpenChange,
    queryClient,
    runAsyncAction,
    session,
    summary,
    themePreference,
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

  const [prevOpen, setPrevOpen] = useState(open)
  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) {
      setQuery('')
      setActiveIndex(0)
    }
  }

  useEffect(() => {
    if (!open || !activeCommand) return
    itemRefs.current.get(activeCommand.id)?.scrollIntoView({ block: 'nearest' })
  }, [activeCommand, open])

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

  const onInputKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      if (ordered.length > 0) setActiveIndex((index) => (index + 1) % ordered.length)
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      if (ordered.length > 0) {
        setActiveIndex((index) => (index - 1 + ordered.length) % ordered.length)
      }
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
      <ListBox.Item
        key={command.id}
        id={command.id}
        textValue={command.title}
        ref={(element) => {
          if (element) itemRefs.current.set(command.id, element)
          else itemRefs.current.delete(command.id)
        }}
        onAction={command.run}
        onHoverStart={() => setActiveIndex(index)}
        className={cn(
          'min-h-0 gap-2 rounded-md py-1.5 text-[13px]',
          isActive && 'bg-default',
        )}
      >
        <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <div className="min-w-0 flex-1">
          <div className="truncate">{command.title}</div>
          {command.description && (
            <div className="truncate text-[11px] text-muted-foreground">
              {command.description}
            </div>
          )}
        </div>
        {command.hint && (
          <span className="shrink-0 font-mono text-[10px] text-muted-foreground">
            {command.hint}
          </span>
        )}
        {isActive && (
          <CornerDownLeftIcon
            aria-hidden="true"
            className="size-3.5 shrink-0 text-muted-foreground"
          />
        )}
      </ListBox.Item>
    )
  }

  return (
    <Modal state={modalState}>
      <Modal.Trigger>
        <span className="hidden" aria-hidden="true" />
      </Modal.Trigger>
      <Modal.Backdrop variant="opaque">
        <Modal.Container placement="top" size="lg" scroll="outside">
          <Modal.Dialog className="gap-0 overflow-hidden p-0">
            <Modal.Heading className="sr-only">Command palette</Modal.Heading>

            <div className="flex items-center gap-2 border-b px-3">
              <SearchIcon
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground"
              />
              <input
                autoFocus
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value)
                  setActiveIndex(0)
                }}
                onKeyDown={onInputKeyDown}
                placeholder="Search pages, quick actions, accounts, themes..."
                aria-label="Search commands"
                autoComplete="off"
                spellCheck={false}
                className="h-11 w-full bg-transparent text-[13px] outline-none placeholder:text-muted-foreground"
              />
              <kbd className="shrink-0 rounded border border-border bg-default px-1 font-mono text-[10px] leading-4 text-muted-foreground">
                esc
              </kbd>
            </div>

            <div className="max-h-[55vh] overflow-y-auto p-1.5">
              {ordered.length === 0 ? (
                <p className="px-2 py-6 text-center text-[13px] text-muted-foreground">
                  No results for &ldquo;{query}&rdquo;
                </p>
              ) : (
                <ListBox aria-label="Commands" selectionMode="none">
                  {grouped.map((group) => (
                    <ListBox.Section key={group.section}>
                      <Header className="px-2 pt-1.5 pb-1 text-[11px] font-medium text-muted-foreground">
                        {group.section}
                      </Header>
                      {group.items.map(renderCommand)}
                    </ListBox.Section>
                  ))}
                </ListBox>
              )}
            </div>

            <div className="flex items-center gap-3 border-t px-3 py-2 text-[11px] text-muted-foreground">
              <span className="flex items-center gap-1">
                <Kbd>↑↓</Kbd> navigate
              </span>
              <span className="flex items-center gap-1">
                <Kbd>↵</Kbd> select
              </span>
              <span className="flex items-center gap-1">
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
    <kbd className="rounded border border-border bg-default px-1 font-mono text-[10px] leading-4 text-muted-foreground">
      {children}
    </kbd>
  )
}
