import { CircleIcon, LoaderCircleIcon, SquareIcon } from 'lucide-react'

import type { RecorderStatus } from '@/api/recorder'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { cn } from '@/lib/utils'

interface RecordingPanelProps {
  status: RecorderStatus
  /** Server-reported elapsed time interpolated with local one-second ticks. */
  elapsedMs: number
  startPending: boolean
  stopPending: boolean
  stopPlayPending: boolean
  onStart: () => void
  onStop: () => void
  onStopPlay: () => void
}

function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(total / 3600)
  const minutes = String(Math.floor((total % 3600) / 60)).padStart(2, '0')
  const seconds = String(total % 60).padStart(2, '0')
  if (hours > 0) {
    return `${String(hours).padStart(2, '0')}:${minutes}:${seconds}`
  }
  return `${minutes}:${seconds}`
}

const EQUALIZER_BARS = [
  { height: 'h-2.5', delay: '0ms', duration: '700ms' },
  { height: 'h-5', delay: '150ms', duration: '550ms' },
  { height: 'h-3.5', delay: '300ms', duration: '650ms' },
  { height: 'h-4', delay: '75ms', duration: '600ms' },
] as const

/** Record/stop controls for the connected voice session. */
export function RecordingPanel({
  status,
  elapsedMs,
  startPending,
  stopPending,
  stopPlayPending,
  onStart,
  onStop,
  onStopPlay,
}: RecordingPanelProps) {
  const stateBadge = status.isRecording ? (
    <div className="flex items-center gap-2.5">
      <div
        aria-hidden="true"
        className="flex h-5 items-end gap-0.5"
        title="Live audio capture active"
      >
        {EQUALIZER_BARS.map((bar, index) => (
          <span
            key={index}
            className={cn(
              'w-1 origin-bottom animate-pulse rounded-full bg-destructive',
              bar.height,
            )}
            style={{
              animationDelay: bar.delay,
              animationDuration: bar.duration,
            }}
          />
        ))}
      </div>
      <Badge variant="destructive">
        <span aria-hidden="true" className="relative flex size-1.5">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-current opacity-75" />
          <span className="relative inline-flex size-1.5 rounded-full bg-current" />
        </span>
        Recording
      </Badge>
    </div>
  ) : status.isPlayingRecording ? (
    <Badge variant="secondary">Playing back</Badge>
  ) : (
    <Badge variant="outline">Idle</Badge>
  )

  return (
    <Card
      className={cn(
        'transition-colors',
        status.isRecording &&
          'border-destructive/60 ring-2 ring-destructive/20',
      )}
    >
      <CardHeader>
        <CardTitle>Session</CardTitle>
        <CardDescription>Capture the voice channel you are connected to.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs tracking-wide text-muted-foreground uppercase">Session length</p>
            <p aria-live="off" className="font-mono text-3xl font-semibold tabular-nums">
              {formatClock(elapsedMs)}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {status.isConnectedToVoice
                ? `#${status.channelName} · ${status.guildName}`
                : 'Not connected — join a voice channel above to start recording.'}
            </p>
          </div>
          {stateBadge}
        </div>

        <div
          className="flex flex-wrap items-center gap-2"
          role="group"
          aria-label="Recorder controls"
        >
          {!status.isRecording && (
            <Button onClick={onStart} disabled={startPending || !status.isConnectedToVoice}>
              {startPending ? (
                <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
              ) : (
                <CircleIcon aria-hidden="true" />
              )}
              Start recording
            </Button>
          )}
          {status.isRecording && (
            <Button variant="destructive" onClick={onStop} disabled={stopPending}>
              {stopPending ? (
                <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
              ) : (
                <SquareIcon aria-hidden="true" />
              )}
              Stop recording
            </Button>
          )}
          {status.isPlayingRecording && (
            <Button variant="outline" onClick={onStopPlay} disabled={stopPlayPending}>
              {stopPlayPending && (
                <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
              )}
              Stop playback
            </Button>
          )}
        </div>

        <p className="text-xs text-muted-foreground">
          Captures are saved automatically when the recording stops.
        </p>
      </CardContent>
    </Card>
  )
}
