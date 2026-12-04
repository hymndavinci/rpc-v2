import { useEffect, useRef } from 'react'
import {
  ListMusicIcon,
  LoaderCircleIcon,
  PauseIcon,
  PlayIcon,
  SkipBackIcon,
  SkipForwardIcon,
  Volume1Icon,
  Volume2Icon,
  VolumeXIcon,
} from 'lucide-react'

import { FALLBACK_COVER, type MusicStatus } from '@/api/music'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Slider } from '@/components/ui/slider'
import { StatusPill } from '@/components/ui/status-badge'
import { clamp, formatMs } from './format'
import { StopButton } from './stop-button'

interface NowPlayingProps {
  status: MusicStatus
  connected: boolean
  effectivePaused: boolean
  /** Interpolated position in ms (poll position + local tick). */
  displayPosition: number
  seekPreview: number | null
  effectiveVolume: number
  skipPending: boolean
  previousPending: boolean
  pausePending: boolean
  stopPending: boolean
  onSeekPreview: (positionMs: number) => void
  onSeekCommit: (positionMs: number) => void
  onVolumeChange: (volume: number) => void
  onSkip: () => void
  onPrevious: () => void
  onTogglePause: () => void
  onStop: () => void
}

function isExternalHttpUrl(value: string | null): value is string {
  return typeof value === 'string' && /^https?:\/\//i.test(value)
}

export function NowPlaying({
  status,
  connected,
  effectivePaused,
  displayPosition,
  seekPreview,
  effectiveVolume,
  skipPending,
  previousPending,
  pausePending,
  stopPending,
  onSeekPreview,
  onSeekCommit,
  onVolumeChange,
  onSkip,
  onPrevious,
  onTogglePause,
  onStop,
}: NowPlayingProps) {
  const track = status.nowPlaying
  const hasTrack = track !== null
  const duration = Math.max(status.duration, 0)
  const canSeek = connected && hasTrack && duration > 1000
  const sliderValue = clamp(seekPreview ?? displayPosition, 0, duration || 0)
  const volume = clamp(effectiveVolume, 0, 100)
  const VolumeIcon = volume === 0 ? VolumeXIcon : volume < 50 ? Volume1Icon : Volume2Icon

  const lastNonZeroVolumeRef = useRef<number>(volume > 0 ? volume : 50)
  useEffect(() => {
    if (volume > 0) {
      lastNonZeroVolumeRef.current = volume
    }
  }, [volume])

  const handleToggleVolumeMute = () => {
    if (!connected || !hasTrack) return
    if (volume > 0) {
      lastNonZeroVolumeRef.current = volume
      onVolumeChange(0)
    } else {
      onVolumeChange(lastNonZeroVolumeRef.current || 50)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Now playing</CardTitle>
        <CardDescription>
          {connected ? status.guildName : 'Join a voice channel to start listening.'}
        </CardDescription>
        {track && (
          <CardAction>
            {status.isPlaying && !effectivePaused ? (
              <StatusPill tone="online" label="Playing" pulse />
            ) : (
              <StatusPill tone="offline" label="Paused" />
            )}
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="flex flex-col gap-3.5">
        {track ? (
          <div className="flex items-center gap-3.5 rounded-[3px] border border-separator bg-secondary/40 p-3">
            <img
              key={track.uri ?? track.title}
              src={track.cover ?? FALLBACK_COVER}
              alt=""
              loading="lazy"
              className="size-20 shrink-0 rounded-[3px] border border-separator object-cover sm:size-24"
              onError={(event) => {
                const image = event.currentTarget
                if (!image.dataset.fallback) {
                  image.dataset.fallback = 'true'
                  image.src = FALLBACK_COVER
                }
              }}
            />
            <div className="min-w-0 flex-1 space-y-1">
              {isExternalHttpUrl(track.uri) ? (
                <a
                  href={track.uri}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block truncate text-base font-bold tracking-tight text-foreground hover:underline sm:text-lg"
                  title={track.title}
                >
                  {track.title}
                </a>
              ) : (
                <p
                  className="truncate text-base font-bold tracking-tight text-foreground sm:text-lg"
                  title={track.title}
                >
                  {track.title}
                </p>
              )}
              <p className="truncate text-sm font-medium text-muted-foreground" title={track.author}>
                {track.author}
              </p>
              {track.requester && (
                <p
                  className="inline-block max-w-full truncate rounded-[3px] border border-separator bg-card px-2 py-0.5 text-xs font-medium text-muted-foreground"
                  title={`Requested by ${track.requester}`}
                >
                  Requested by {track.requester}
                </p>
              )}
            </div>
          </div>
        ) : (
          <div className="flex items-center gap-3.5 rounded-[3px] border border-dashed border-separator bg-secondary/40 p-3 text-muted-foreground">
            <span
              aria-hidden="true"
              className="flex size-16 shrink-0 items-center justify-center rounded-[3px] bg-secondary text-muted-foreground"
            >
              <ListMusicIcon className="size-6" />
            </span>
            <div className="space-y-0.5">
              <p className="text-sm font-semibold text-foreground">
                Deck idle
              </p>
              <p className="text-xs text-muted-foreground">
                {connected
                  ? 'Nothing is queued yet. Search for a track below.'
                  : 'Not connected to voice.'}
              </p>
            </div>
          </div>
        )}

        <div className="flex flex-col gap-2">
          <Slider
            aria-label="Seek"
            value={[sliderValue]}
            min={0}
            max={duration || 1}
            step={1000}
            disabled={!canSeek}
            onValueChange={(value) => onSeekPreview(value[0] ?? 0)}
            onValueCommit={(value) => onSeekCommit(value[0] ?? 0)}
          />
          <div className="flex items-center justify-between font-mono text-xs font-medium text-foreground tabular-nums">
            <span className="rounded-[3px] border border-separator bg-secondary px-1.5 py-0.5">
              {formatMs(sliderValue)}
            </span>
            <span className="rounded-[3px] border border-separator bg-secondary px-1.5 py-0.5 text-muted-foreground">
              {formatMs(duration)}
            </span>
          </div>
        </div>

        <div
          className="flex flex-wrap items-center gap-2 rounded-[3px] border border-separator bg-secondary/40 p-2.5"
          role="group"
          aria-label="Playback transport controls"
        >
          <Button
            type="button"
            variant="outline"
            size="icon"
            onClick={onPrevious}
            disabled={!connected || previousPending}
            aria-label="Previous track"
            title="Previous track"
          >
            {previousPending ? (
              <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
            ) : (
              <SkipBackIcon aria-hidden="true" />
            )}
          </Button>
          <Button
            type="button"
            variant="default"
            onClick={onTogglePause}
            disabled={!connected || !hasTrack || pausePending}
            aria-label={effectivePaused ? 'Resume playback' : 'Pause playback'}
          >
            {pausePending ? (
              <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
            ) : effectivePaused ? (
              <PlayIcon aria-hidden="true" />
            ) : (
              <PauseIcon aria-hidden="true" />
            )}
            {effectivePaused ? 'Resume' : 'Pause'}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={onSkip}
            disabled={!connected || skipPending}
            aria-label="Skip to next track"
          >
            {skipPending ? (
              <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
            ) : (
              <SkipForwardIcon aria-hidden="true" />
            )}
            Skip
          </Button>
          <StopButton connected={connected} pending={stopPending} onStop={onStop} />
        </div>

        <div className="flex items-center gap-2.5 border-t border-separator pt-3">
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            onClick={handleToggleVolumeMute}
            disabled={!connected || !hasTrack}
            aria-label={volume === 0 ? 'Restore volume' : 'Mute playback volume'}
            title={volume === 0 ? 'Restore volume' : 'Mute volume'}
          >
            <VolumeIcon aria-hidden="true" className="size-4" />
          </Button>
          <Slider
            aria-label={`Volume, ${Math.round(volume)} percent`}
            value={[volume]}
            min={0}
            max={100}
            step={1}
            disabled={!connected || !hasTrack}
            onValueChange={(value) => onVolumeChange(value[0] ?? 0)}
          />
          <span className="w-12 shrink-0 rounded-[3px] border border-separator bg-secondary px-1.5 py-0.5 text-center font-mono text-xs font-medium text-foreground tabular-nums">
            {Math.round(volume)}%
          </span>
        </div>
      </CardContent>
    </Card>
  )
}
