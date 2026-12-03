import { Link } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Chip, toast } from '@heroui/react'
import {
  ArrowUpRightIcon,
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
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { friendlyErrorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'

import { formatUptime } from '@/lib/format'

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

function CardLink({ to, label }: { to: string; label: string }) {
  return (
    <Link
      to={to}
      className="inline-flex shrink-0 items-center gap-0.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      {label}
      <ArrowUpRightIcon aria-hidden="true" className="size-3.5" />
    </Link>
  )
}

interface LiveControlsStripProps {
  activeAccount: number | null
  hidden?: boolean
}

export function LiveControlsStrip({ activeAccount, hidden = false }: LiveControlsStripProps) {
  const queryClient = useQueryClient()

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
  const musicActivelyPlaying = summary.music.isPlaying && !summary.music.paused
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

  const musicBusy = musicPlayPause.isPending || musicSkip.isPending

  return (
    <section aria-label="Live controls">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {/* Stream Badge */}
        <Card size="sm">
          <CardContent className="flex h-full flex-col justify-between gap-2.5">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <RadioIcon
                    aria-hidden="true"
                    className={cn(
                      'size-4 shrink-0',
                      summary.stream.isRunning ? 'text-status-online' : 'text-muted-foreground',
                    )}
                  />
                  <span className="truncate text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Stream Badge
                  </span>
                </div>
                {loading ? (
                  <Skeleton className="h-5 w-14 rounded-full" />
                ) : (
                  <Chip
                    color={
                      summary.stream.isRunning
                        ? 'success'
                        : summary.stream.status === 'error'
                          ? 'danger'
                          : 'default'
                    }
                    variant="soft"
                    size="sm"
                    className="gap-1"
                  >
                    {summary.stream.isRunning && (
                      <span
                        aria-hidden="true"
                        className="size-1.5 animate-pulse rounded-full bg-status-online"
                      />
                    )}
                    {summary.stream.isRunning
                      ? 'LIVE'
                      : summary.stream.status === 'error'
                        ? 'Error'
                        : 'Idle'}
                  </Chip>
                )}
              </div>
              {loading ? (
                <Skeleton className="h-4 w-32" />
              ) : (
                <p className="truncate text-xs text-foreground/85" title={streamDetail}>
                  {streamDetail}
                </p>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-separator/70 pt-2">
              <Button
                type="button"
                size="xs"
                variant={summary.stream.isRunning ? 'destructive' : 'outline'}
                disabled={loading || streamToggle.isPending}
                onClick={() => streamToggle.mutate(summary.stream.isRunning)}
              >
                {streamToggle.isPending ? (
                  <LoaderCircleIcon aria-hidden="true" className="size-3 animate-spin" />
                ) : summary.stream.isRunning ? (
                  <SquareIcon aria-hidden="true" className="size-3" />
                ) : (
                  <PlayIcon aria-hidden="true" className="size-3" />
                )}
                {summary.stream.isRunning ? 'Stop' : 'Start'}
              </Button>
              <CardLink to="/stream" label="Stream" />
            </div>
          </CardContent>
        </Card>

        {/* AFK Mode */}
        <Card size="sm">
          <CardContent className="flex h-full flex-col justify-between gap-2.5">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <CoffeeIcon
                    aria-hidden="true"
                    className={cn(
                      'size-4 shrink-0',
                      summary.afk.isOn ? 'text-warning' : 'text-muted-foreground',
                    )}
                  />
                  <span className="truncate text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    AFK Mode
                  </span>
                </div>
                {loading ? (
                  <Skeleton className="h-5 w-12 rounded-full" />
                ) : (
                  <Chip
                    color={summary.afk.isOn ? 'warning' : 'default'}
                    variant="soft"
                    size="sm"
                  >
                    {summary.afk.isOn ? 'ON' : 'OFF'}
                  </Chip>
                )}
              </div>
              {loading ? (
                <Skeleton className="h-4 w-36" />
              ) : (
                <p className="truncate text-xs text-foreground/85" title={afkDetail}>
                  {afkDetail}
                </p>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-separator/70 pt-2">
              <div className="flex items-center gap-2">
                <Switch
                  size="sm"
                  checked={summary.afk.isOn}
                  disabled={loading || afkToggle.isPending}
                  onCheckedChange={(checked) => afkToggle.mutate(checked)}
                  aria-label="Toggle AFK mode"
                />
                <span className="text-xs text-muted-foreground">
                  {afkToggle.isPending ? 'Saving…' : summary.afk.isOn ? 'Active' : 'Off'}
                </span>
              </div>
              <CardLink to="/afk" label="AFK" />
            </div>
          </CardContent>
        </Card>

        {/* Music */}
        <Card size="sm">
          <CardContent className="flex h-full flex-col justify-between gap-2.5">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <MusicIcon
                    aria-hidden="true"
                    className={cn(
                      'size-4 shrink-0',
                      musicState === 'playing'
                        ? 'text-status-online'
                        : musicState === 'paused'
                          ? 'text-warning'
                          : 'text-muted-foreground',
                    )}
                  />
                  <span className="truncate text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Music
                  </span>
                </div>
                {loading ? (
                  <Skeleton className="h-5 w-16 rounded-full" />
                ) : (
                  <Chip
                    color={
                      musicState === 'playing'
                        ? 'success'
                        : musicState === 'paused'
                          ? 'warning'
                          : 'default'
                    }
                    variant="soft"
                    size="sm"
                  >
                    {musicState === 'playing'
                      ? 'Playing'
                      : musicState === 'paused'
                        ? 'Paused'
                        : 'Idle'}
                  </Chip>
                )}
              </div>
              {loading ? (
                <Skeleton className="h-4 w-40" />
              ) : (
                <p className="truncate text-xs text-foreground/85" title={musicDetail}>
                  {musicDetail}
                </p>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-separator/70 pt-2">
              {hasMusicTrack && summary.music.activeGuildId ? (
                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    size="xs"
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
                      <LoaderCircleIcon aria-hidden="true" className="size-3 animate-spin" />
                    ) : musicActivelyPlaying ? (
                      <PauseIcon aria-hidden="true" className="size-3" />
                    ) : (
                      <PlayIcon aria-hidden="true" className="size-3" />
                    )}
                    {musicActivelyPlaying ? 'Pause' : 'Play'}
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    disabled={loading || musicBusy}
                    aria-label="Skip track"
                    onClick={() => {
                      if (!summary.music.activeGuildId) return
                      musicSkip.mutate(summary.music.activeGuildId)
                    }}
                  >
                    {musicSkip.isPending ? (
                      <LoaderCircleIcon aria-hidden="true" className="size-3 animate-spin" />
                    ) : (
                      <SkipForwardIcon aria-hidden="true" className="size-3" />
                    )}
                    Skip
                  </Button>
                </div>
              ) : (
                <span className="text-xs text-muted-foreground">
                  {summary.music.isConnectedToVoice ? 'Queue empty' : 'Not in voice'}
                </span>
              )}
              <CardLink to="/music" label="Music" />
            </div>
          </CardContent>
        </Card>

        {/* Quests */}
        <Card size="sm">
          <CardContent className="flex h-full flex-col justify-between gap-2.5">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <TargetIcon
                    aria-hidden="true"
                    className={cn(
                      'size-4 shrink-0',
                      summary.quest.isRunning ? 'text-status-online' : 'text-muted-foreground',
                    )}
                  />
                  <span className="truncate text-xs font-medium uppercase tracking-wide text-muted-foreground">
                    Quests
                  </span>
                </div>
                {loading ? (
                  <Skeleton className="h-5 w-16 rounded-full" />
                ) : (
                  <Chip
                    color={summary.quest.isRunning ? 'success' : 'default'}
                    variant="soft"
                    size="sm"
                    className="gap-1"
                  >
                    {summary.quest.isRunning && (
                      <span
                        aria-hidden="true"
                        className="size-1.5 animate-pulse rounded-full bg-status-online"
                      />
                    )}
                    {summary.quest.isRunning ? 'Running' : 'Idle'}
                  </Chip>
                )}
              </div>
              {loading ? (
                <Skeleton className="h-4 w-32" />
              ) : (
                <p className="truncate text-xs text-foreground/85" title={questDetail}>
                  {questDetail}
                </p>
              )}
            </div>

            <div className="flex items-center justify-between gap-2 border-t border-separator/70 pt-2">
              <Button
                type="button"
                size="xs"
                variant={summary.quest.isRunning ? 'destructive' : 'outline'}
                disabled={loading || questToggle.isPending}
                onClick={() => questToggle.mutate(summary.quest.isRunning)}
              >
                {questToggle.isPending ? (
                  <LoaderCircleIcon aria-hidden="true" className="size-3 animate-spin" />
                ) : summary.quest.isRunning ? (
                  <SquareIcon aria-hidden="true" className="size-3" />
                ) : (
                  <PlayIcon aria-hidden="true" className="size-3" />
                )}
                {summary.quest.isRunning ? 'Stop' : 'Start'}
              </Button>
              <CardLink to="/quest" label="Quests" />
            </div>
          </CardContent>
        </Card>
      </div>
    </section>
  )
}
