import {
  BotIcon,
  CircleIcon,
  LoaderCircleIcon,
  SquareIcon,
  Volume2Icon,
  VolumeXIcon,
} from 'lucide-react'

import type { RecorderStatus, VoiceMember } from '@/api/recorder'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'

interface RecordingPanelProps {
  status: RecorderStatus
  /** Server-reported elapsed time interpolated with local one-second ticks. */
  elapsedMs: number
  startPending: boolean
  stopPending: boolean
  stopPlayPending: boolean
  filterPending: boolean
  onStart: () => void
  onStop: () => void
  onStopPlay: () => void
  onToggleIgnoreBots: (ignoreBots: boolean) => void
  onToggleMuteUser: (member: VoiceMember) => void
  onClearMutedUsers: () => void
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
  filterPending,
  onStart,
  onStop,
  onStopPlay,
  onToggleIgnoreBots,
  onToggleMuteUser,
  onClearMutedUsers,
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

        <Separator />

        <div className="space-y-3">
          <div className="flex items-center justify-between gap-3">
            <div className="space-y-0.5">
              <Label htmlFor="recorder-ignore-bots" className="flex items-center gap-1.5 text-sm">
                <BotIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />
                Ignore bots
              </Label>
              <p className="text-xs text-muted-foreground">
                Automatically mute music bots and other bot accounts so only users are recorded.
              </p>
            </div>
            <Switch
              id="recorder-ignore-bots"
              checked={status.ignoreBots}
              disabled={filterPending}
              onCheckedChange={onToggleIgnoreBots}
              aria-label="Ignore bots in recordings"
            />
          </div>

          {!status.isConnectedToVoice && status.mutedUserIds.length > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs text-muted-foreground">
                {status.mutedUserIds.length} manually muted{' '}
                {status.mutedUserIds.length === 1 ? 'user' : 'users'}
              </p>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={filterPending}
                onClick={onClearMutedUsers}
                className="h-6 px-2 text-xs text-muted-foreground"
              >
                Clear manual mutes ({status.mutedUserIds.length})
              </Button>
            </div>
          )}

          {status.isConnectedToVoice && (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  Members in voice ({status.voiceMembers.length})
                </p>
                {status.mutedUserIds.length > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={filterPending}
                    onClick={onClearMutedUsers}
                    className="h-6 px-2 text-xs text-muted-foreground"
                  >
                    Clear manual mutes ({status.mutedUserIds.length})
                  </Button>
                )}
              </div>

              {status.voiceMembers.length === 0 ? (
                <p className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
                  No other members detected in this voice channel yet.
                </p>
              ) : (
                <ul className="divide-y rounded-md border">
                  {status.voiceMembers.map((member) => {
                    const lockedByBotToggle = member.isMutedByBotFilter
                    return (
                      <li
                        key={member.id}
                        className={cn(
                          'flex items-center justify-between gap-3 px-3 py-2 text-sm',
                          member.isMuted && 'bg-muted/30',
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <div className="relative flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-xs font-medium">
                            {member.avatarUrl ? (
                              <img
                                src={member.avatarUrl}
                                alt=""
                                className={cn(
                                  'size-full object-cover',
                                  member.isMuted && 'opacity-50 grayscale',
                                )}
                              />
                            ) : (
                              <span>{member.displayName.slice(0, 1).toUpperCase()}</span>
                            )}
                            {member.isSpeaking && !member.isMuted && (
                              <span
                                aria-label="Speaking"
                                className="absolute right-0 bottom-0 size-2 rounded-full bg-emerald-500 ring-2 ring-background"
                              />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              <span
                                className={cn(
                                  'truncate font-medium',
                                  member.isMuted && 'text-muted-foreground line-through',
                                )}
                              >
                                {member.displayName}
                              </span>
                              {member.isBot && (
                                <Badge variant="secondary" className="h-4 px-1 text-[10px]">
                                  BOT
                                </Badge>
                              )}
                            </div>
                            <p className="truncate text-xs text-muted-foreground">
                              @{member.username}
                            </p>
                          </div>
                        </div>

                        {lockedByBotToggle ? (
                          <Badge variant="outline" className="shrink-0 gap-1 text-xs">
                            <VolumeXIcon aria-hidden="true" className="size-3" />
                            Auto-muted
                          </Badge>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            variant={member.isManuallyMuted ? 'destructive' : 'outline'}
                            disabled={filterPending}
                            onClick={() => onToggleMuteUser(member)}
                            className="h-7 shrink-0 gap-1.5 px-2.5 text-xs"
                          >
                            {member.isManuallyMuted ? (
                              <>
                                <VolumeXIcon aria-hidden="true" className="size-3.5" />
                                Muted
                              </>
                            ) : (
                              <>
                                <Volume2Icon aria-hidden="true" className="size-3.5" />
                                {status.isRecording ? 'Recording' : 'Active'}
                              </>
                            )}
                          </Button>
                        )}
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
