import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from '@heroui/react'
import {
  ArrowRightIcon,
  CoffeeIcon,
  LoaderCircleIcon,
  MusicIcon,
  PauseIcon,
  PlayIcon,
  RadioIcon,
  SkipForwardIcon,
  SquareIcon,
  TargetIcon,
} from 'lucide-react'

import { fetchAfk, saveAfk } from '@/api/afk'
import { api } from '@/api/client'
import {
  liveSummaryQueryKey,
  useLiveSummary,
  type LiveSummary,
} from '@/api/live-summary'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { StatusPill } from '@/components/ui/status-badge'
import { Switch } from '@/components/ui/switch'
import { friendlyErrorMessage } from '@/lib/errors'
import { formatUptime } from '@/lib/format'
import { cn } from '@/lib/utils'

const DEFAULT_SUMMARY: LiveSummary = {
  stream: {
    isRunning: false,
    status: 'idle',
    guildName: '',
    channelName: '',
    sessionElapsedMs: 0,
    configured: false,
  },
  afk: {
    isOn: false,
    reason: '',
    logsEnabled: false,
  },
  music: {
    isPlaying: false,
    paused: false,
    isConnectedToVoice: false,
    title: '',
    channelName: '',
    activeGuildId: null,
  },
  quest: {
    isRunning: false,
  },
  worker: {
    slim: false,
  },
}

function CardLink({ to, moduleName }: { to: string; moduleName: string }) {
  return (
    <Link
      to={to}
      aria-label={`Open ${moduleName}`}
      className="inline-flex shrink-0 items-center gap-1 rounded-[3px] px-2 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      Open
      <ArrowRightIcon aria-hidden="true" className="size-3.5" />
    </Link>
  )
}

interface LiveControlsStripProps {
  activeAccount: number | null
  hidden?: boolean
}

export function LiveControlsStrip({ activeAccount, hidden = false }: LiveControlsStripProps) {
  const queryClient = useQueryClient()
  const [confirmStopStreamOpen, setConfirmStopStreamOpen] = useState(false)
  const [confirmStopAllOpen, setConfirmStopAllOpen] = useState(false)

  const summaryQuery = useLiveSummary(hidden, activeAccount)

  const summary = summaryQuery.data ?? DEFAULT_SUMMARY
  const loading = summaryQuery.isPending
  const unavailable = summaryQuery.isError && !summaryQuery.data

  const invalidateSummary = () => {
    void queryClient.invalidateQueries({ queryKey: liveSummaryQueryKey(activeAccount) })
  }

  const streamToggle = useMutation({
    mutationFn: async (stop: boolean) => {
      if (stop) {
        await api.post('/api/stream/stop')
      } else {
        await api.post('/api/stream/start', {})
      }
    },
    onSuccess: (_data, stop) => {
      toast.success(stop ? 'Stream stopped' : 'Stream started')
      invalidateSummary()
      void queryClient.invalidateQueries({ queryKey: ['stream'] })
    },
    onError: (error, stop) => {
      toast.danger(
        friendlyErrorMessage(
          error,
          stop ? 'Could not stop stream.' : 'Could not start stream. Check channel config.',
        ),
      )
    },
  })

  const afkToggle = useMutation({
    mutationFn: async (nextIsOn: boolean) => {
      let reason = summary.afk.reason
      let logsEnabled = summary.afk.logsEnabled

      // If live-summary has not loaded yet (e.g. error state), fetch current
      // AFK settings so toggling from Home preserves reason and logsEnabled.
      if (!summaryQuery.data) {
        try {
          const current = await fetchAfk()
          logsEnabled = current.settings.logsEnabled
          reason = current.settings.reason
        } catch {
          logsEnabled = true
        }
      }

      await saveAfk({
        isOn: nextIsOn,
        reason,
        logsEnabled,
      })
    },
    onSuccess: (_data, nextIsOn) => {
      toast.success(nextIsOn ? 'AFK mode enabled' : 'AFK mode disabled')
      invalidateSummary()
      void queryClient.invalidateQueries({ queryKey: ['afk'] })
      void queryClient.invalidateQueries({ queryKey: ['logs'] })
    },
    onError: (error) => {
      toast.danger(friendlyErrorMessage(error, 'Could not update AFK mode.'))
    },
  })

  const musicPlayPause = useMutation({
    mutationFn: async ({ guildId, resume }: { guildId: string; resume: boolean }) => {
      await api.post(resume ? '/api/music/resume' : '/api/music/pause', { guildId })
    },
    onSuccess: (_data, { resume }) => {
      toast.success(resume ? 'Playback resumed' : 'Playback paused')
      invalidateSummary()
      void queryClient.invalidateQueries({ queryKey: ['music'] })
    },
    onError: (error, { resume }) => {
      toast.danger(
        friendlyErrorMessage(
          error,
          resume ? 'Could not resume playback.' : 'Could not pause playback.',
        ),
      )
    },
  })

  const musicSkip = useMutation({
    mutationFn: async (guildId: string) => {
      await api.post('/api/music/skip', { guildId })
    },
    onSuccess: () => {
      toast.success('Skipped track')
      invalidateSummary()
      void queryClient.invalidateQueries({ queryKey: ['music'] })
    },
    onError: (error) => {
      toast.danger(friendlyErrorMessage(error, 'Could not skip track.'))
    },
  })

  const questToggle = useMutation({
    mutationFn: async (stop: boolean) => {
      await api.post(stop ? '/api/quest/stop' : '/api/quest/start')
    },
    onSuccess: (_data, stop) => {
      toast.success(stop ? 'Quest automation stopped' : 'Quest automation started')
      invalidateSummary()
      void queryClient.invalidateQueries({ queryKey: ['quests'] })
    },
    onError: (error, stop) => {
      toast.danger(
        friendlyErrorMessage(
          error,
          stop ? 'Could not stop quests.' : 'Could not start quests.',
        ),
      )
    },
  })

  const musicActivelyPlaying = summary.music.isPlaying && !summary.music.paused

  const stopAll = useMutation({
    mutationFn: async () => {
      const tasks: Array<{ name: string; run: () => Promise<unknown> }> = []
      if (summary.stream.isRunning) {
        tasks.push({ name: 'Stream Badge', run: () => api.post('/api/stream/stop') })
      }
      if (summary.afk.isOn) {
        tasks.push({
          name: 'AFK Mode',
          run: () =>
            saveAfk({
              isOn: false,
              reason: summary.afk.reason,
              logsEnabled: summary.afk.logsEnabled,
            }),
        })
      }
      if (musicActivelyPlaying && summary.music.activeGuildId) {
        const guildId = summary.music.activeGuildId
        tasks.push({
          name: 'Music',
          run: () => api.post('/api/music/pause', { guildId }),
        })
      }
      if (summary.quest.isRunning) {
        tasks.push({ name: 'Quests', run: () => api.post('/api/quest/stop') })
      }

      const settled = await Promise.allSettled(tasks.map((task) => task.run()))
      const failed = tasks
        .filter((_, index) => settled[index]?.status === 'rejected')
        .map((task) => task.name)
      return { total: tasks.length, failed }
    },
    onSuccess: ({ total, failed }) => {
      invalidateSummary()
      void queryClient.invalidateQueries({ queryKey: ['stream'] })
      void queryClient.invalidateQueries({ queryKey: ['afk'] })
      void queryClient.invalidateQueries({ queryKey: ['logs'] })
      void queryClient.invalidateQueries({ queryKey: ['music'] })
      void queryClient.invalidateQueries({ queryKey: ['quests'] })

      if (total === 0) {
        toast.info('No active controls to stop')
      } else if (failed.length === 0) {
        toast.success(`Stopped ${total} active ${total === 1 ? 'control' : 'controls'}`)
      } else {
        toast.danger(`Could not stop: ${failed.join(', ')}`)
      }
    },
    onError: (error) => {
      toast.danger(friendlyErrorMessage(error, 'Could not stop active controls.'))
    },
  })

  const streamElapsed =
    summary.stream.isRunning && summary.stream.sessionElapsedMs > 0
      ? formatUptime(Math.floor(summary.stream.sessionElapsedMs / 1_000))
      : null
  const streamDetail = summary.stream.channelName
    ? `#${summary.stream.channelName}${streamElapsed ? ` · ${streamElapsed}` : summary.stream.guildName ? ` · ${summary.stream.guildName}` : ''}`
    : unavailable
      ? 'Status unavailable'
      : 'Not configured'

  const afkDetail = summary.afk.reason.trim()
    ? summary.afk.reason.trim()
    : summary.afk.isOn
      ? 'Auto-reply active'
      : unavailable
        ? 'Status unavailable'
        : 'Auto-reply off'

  const hasMusicTrack = Boolean(
    summary.music.activeGuildId &&
      (summary.music.title.trim() !== '' || summary.music.isPlaying || summary.music.paused),
  )
  const musicState: 'playing' | 'paused' | 'idle' = musicActivelyPlaying
    ? 'playing'
    : summary.music.paused
      ? 'paused'
      : 'idle'
  const musicDetail =
    summary.music.title.trim() !== ''
      ? summary.music.title
      : summary.music.isConnectedToVoice
        ? summary.music.channelName
          ? `Voice · #${summary.music.channelName}`
          : 'Connected to voice'
        : unavailable
          ? 'Status unavailable'
          : 'No track playing'

  const questDetail = summary.quest.isRunning
    ? 'Completing active quests'
    : unavailable
      ? 'Status unavailable'
      : 'Automation idle'

  const musicBusy = musicPlayPause.isPending || musicSkip.isPending || stopAll.isPending
  const activeCount = [
    summary.stream.isRunning,
    summary.afk.isOn,
    musicActivelyPlaying && Boolean(summary.music.activeGuildId),
    summary.quest.isRunning,
  ].filter(Boolean).length

  return (
    <section aria-label="Live controls">
      <Card className="gap-0 overflow-hidden p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-separator px-4 py-3">
          <h2 className="text-[15px] font-semibold tracking-tight text-foreground">
            Live controls
          </h2>
          <div className="flex items-center gap-2.5">
            {loading ? (
              <Skeleton className="h-5 w-16 rounded-[3px]" />
            ) : (
              <>
                <span className="font-mono text-xs font-medium tabular-nums text-muted-foreground">
                  {activeCount}/4 active
                </span>
                {activeCount > 1 && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={stopAll.isPending}
                    onClick={() => setConfirmStopAllOpen(true)}
                  >
                    {stopAll.isPending && (
                      <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
                    )}
                    Stop all
                  </Button>
                )}
              </>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2">
          {/* Stream Badge */}
          <div
            className={cn(
              'flex h-full flex-col justify-between gap-3 border-b border-separator p-4 transition-colors sm:border-r',
              summary.stream.isRunning ? 'bg-secondary/50' : 'bg-card',
            )}
          >
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <RadioIcon
                    aria-hidden="true"
                    className={cn(
                      'size-4 shrink-0',
                      summary.stream.isRunning ? 'text-foreground' : 'text-muted-foreground',
                    )}
                  />
                  <span className="truncate text-sm font-semibold text-foreground">
                    Stream Badge
                  </span>
                </div>
                {loading ? (
                  <Skeleton className="h-5 w-14 rounded-[3px]" />
                ) : (
                  <StatusPill
                    tone={
                      summary.stream.isRunning
                        ? 'online'
                        : summary.stream.status === 'error'
                          ? 'dnd'
                          : 'offline'
                    }
                    pulse={summary.stream.isRunning}
                    label={
                      summary.stream.isRunning
                        ? 'Live'
                        : summary.stream.status === 'error'
                          ? 'Error'
                          : 'Idle'
                    }
                  />
                )}
              </div>
              {loading ? (
                <Skeleton className="h-4 w-32 rounded-[3px]" />
              ) : (
                <p
                  className="truncate text-xs tabular-nums text-muted-foreground"
                  title={streamDetail}
                >
                  {streamDetail}
                </p>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <Button
                type="button"
                size="sm"
                variant={summary.stream.isRunning ? 'destructive' : 'default'}
                disabled={loading || streamToggle.isPending || stopAll.isPending}
                onClick={() => {
                  if (summary.stream.isRunning) {
                    setConfirmStopStreamOpen(true)
                  } else {
                    streamToggle.mutate(false)
                  }
                }}
              >
                {streamToggle.isPending ? (
                  <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
                ) : summary.stream.isRunning ? (
                  <SquareIcon aria-hidden="true" className="size-3.5" />
                ) : (
                  <PlayIcon aria-hidden="true" className="size-3.5" />
                )}
                {summary.stream.isRunning ? 'Stop' : 'Start'}
              </Button>
              <CardLink to="/stream" moduleName="Stream Badge" />
            </div>
          </div>

          {/* AFK Mode */}
          <div
            className={cn(
              'flex h-full flex-col justify-between gap-3 border-b border-separator p-4 transition-colors',
              summary.afk.isOn ? 'bg-secondary/50' : 'bg-card',
            )}
          >
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <CoffeeIcon
                    aria-hidden="true"
                    className={cn(
                      'size-4 shrink-0',
                      summary.afk.isOn ? 'text-foreground' : 'text-muted-foreground',
                    )}
                  />
                  <span className="truncate text-sm font-semibold text-foreground">AFK Mode</span>
                </div>
                {loading ? (
                  <Skeleton className="h-5 w-14 rounded-[3px]" />
                ) : (
                  <StatusPill
                    tone={summary.afk.isOn ? 'idle' : 'offline'}
                    label={summary.afk.isOn ? 'Active' : 'Off'}
                  />
                )}
              </div>
              {loading ? (
                <Skeleton className="h-4 w-36 rounded-[3px]" />
              ) : (
                <p className="truncate text-xs text-muted-foreground" title={afkDetail}>
                  {afkDetail}
                </p>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <div className="flex items-center gap-2">
                <Switch
                  size="sm"
                  checked={summary.afk.isOn}
                  disabled={loading || afkToggle.isPending || stopAll.isPending}
                  onCheckedChange={(checked) => afkToggle.mutate(checked)}
                  aria-label="Toggle AFK mode"
                />
                <span className="text-xs font-medium text-muted-foreground">
                  {afkToggle.isPending ? 'Saving…' : summary.afk.isOn ? 'Active' : 'Off'}
                </span>
              </div>
              <CardLink to="/afk" moduleName="AFK Mode" />
            </div>
          </div>

          {/* Music */}
          <div
            className={cn(
              'flex h-full flex-col justify-between gap-3 border-b border-separator p-4 transition-colors sm:border-b-0 sm:border-r',
              musicActivelyPlaying ? 'bg-secondary/50' : 'bg-card',
            )}
          >
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <MusicIcon
                    aria-hidden="true"
                    className={cn(
                      'size-4 shrink-0',
                      musicActivelyPlaying ? 'text-foreground' : 'text-muted-foreground',
                    )}
                  />
                  <span className="truncate text-sm font-semibold text-foreground">Music</span>
                </div>
                {loading ? (
                  <Skeleton className="h-5 w-16 rounded-[3px]" />
                ) : (
                  <StatusPill
                    tone={
                      musicState === 'playing'
                        ? 'online'
                        : musicState === 'paused'
                          ? 'idle'
                          : 'offline'
                    }
                    label={
                      musicState === 'playing'
                        ? 'Playing'
                        : musicState === 'paused'
                          ? 'Paused'
                          : 'Idle'
                    }
                  />
                )}
              </div>
              {loading ? (
                <Skeleton className="h-4 w-40 rounded-[3px]" />
              ) : (
                <p className="truncate text-xs text-muted-foreground" title={musicDetail}>
                  {musicDetail}
                </p>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              {hasMusicTrack && summary.music.activeGuildId ? (
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={loading || musicBusy}
                    aria-label={musicActivelyPlaying ? 'Pause music' : 'Resume music'}
                    onClick={() => {
                      if (!summary.music.activeGuildId) return
                      musicPlayPause.mutate({
                        guildId: summary.music.activeGuildId,
                        resume: !musicActivelyPlaying,
                      })
                    }}
                  >
                    {musicPlayPause.isPending ? (
                      <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
                    ) : musicActivelyPlaying ? (
                      <PauseIcon aria-hidden="true" className="size-3.5" />
                    ) : (
                      <PlayIcon aria-hidden="true" className="size-3.5" />
                    )}
                    {musicActivelyPlaying ? 'Pause' : 'Play'}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    disabled={loading || musicBusy}
                    aria-label="Skip track"
                    onClick={() => {
                      if (!summary.music.activeGuildId) return
                      musicSkip.mutate(summary.music.activeGuildId)
                    }}
                  >
                    {musicSkip.isPending ? (
                      <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
                    ) : (
                      <SkipForwardIcon aria-hidden="true" className="size-3.5" />
                    )}
                    Skip
                  </Button>
                </div>
              ) : (
                <span className="text-xs font-medium text-muted-foreground">
                  {summary.music.isConnectedToVoice ? 'Queue empty' : 'Not in voice'}
                </span>
              )}
              <CardLink to="/music" moduleName="Music" />
            </div>
          </div>

          {/* Quests */}
          <div
            className={cn(
              'flex h-full flex-col justify-between gap-3 p-4 transition-colors',
              summary.quest.isRunning ? 'bg-secondary/50' : 'bg-card',
            )}
          >
            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <TargetIcon
                    aria-hidden="true"
                    className={cn(
                      'size-4 shrink-0',
                      summary.quest.isRunning ? 'text-foreground' : 'text-muted-foreground',
                    )}
                  />
                  <span className="truncate text-sm font-semibold text-foreground">Quests</span>
                </div>
                {loading ? (
                  <Skeleton className="h-5 w-16 rounded-[3px]" />
                ) : (
                  <StatusPill
                    tone={summary.quest.isRunning ? 'online' : 'offline'}
                    pulse={summary.quest.isRunning}
                    label={summary.quest.isRunning ? 'Running' : 'Idle'}
                  />
                )}
              </div>
              {loading ? (
                <Skeleton className="h-4 w-32 rounded-[3px]" />
              ) : (
                <p className="truncate text-xs text-muted-foreground" title={questDetail}>
                  {questDetail}
                </p>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <Button
                type="button"
                size="sm"
                variant={summary.quest.isRunning ? 'destructive' : 'default'}
                disabled={loading || questToggle.isPending || stopAll.isPending}
                onClick={() => questToggle.mutate(summary.quest.isRunning)}
              >
                {questToggle.isPending ? (
                  <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
                ) : summary.quest.isRunning ? (
                  <SquareIcon aria-hidden="true" className="size-3.5" />
                ) : (
                  <PlayIcon aria-hidden="true" className="size-3.5" />
                )}
                {summary.quest.isRunning ? 'Stop' : 'Start'}
              </Button>
              <CardLink to="/quest" moduleName="Quests" />
            </div>
          </div>
        </div>
      </Card>

      <AlertDialog open={confirmStopStreamOpen} onOpenChange={setConfirmStopStreamOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Stop 24/7 stream?</AlertDialogTitle>
            <AlertDialogDescription>
              Stopping now ends the active voice stream session.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep running</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => streamToggle.mutate(true)}
            >
              Stop stream
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirmStopAllOpen} onOpenChange={setConfirmStopAllOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Stop all active controls?</AlertDialogTitle>
            <AlertDialogDescription>
              This stops {activeCount} active automations on this account, including any running
              24/7 stream session, AFK mode, music playback, or quest automation.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => stopAll.mutate()}
            >
              Stop all
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  )
}
