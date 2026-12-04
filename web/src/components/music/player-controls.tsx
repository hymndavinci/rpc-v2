import { useState } from 'react'
import {
  LoaderCircleIcon,
  PlusIcon,
  RepeatIcon,
  SearchIcon,
  SparklesIcon,
  XIcon,
} from 'lucide-react'

import type { LoopMode } from '@/api/music'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'

interface PlayerControlsProps {
  connected: boolean
  loop: LoopMode
  autoplay: boolean
  /** A track is currently loaded/playing. */
  hasTrack: boolean
  playPending: boolean
  loopPending?: boolean
  playError: string | null
  /** Resolves true when playback/enqueue succeeded so the input can be cleared. */
  onPlay: (query: string) => Promise<boolean>
  onSelectLoop: (mode: LoopMode) => void
  onToggleAutoplay: () => void
}

const LOOP_OPTIONS: ReadonlyArray<{ mode: LoopMode; label: string }> = [
  { mode: 'none', label: 'Off' },
  { mode: 'track', label: 'Track' },
  { mode: 'queue', label: 'Queue' },
]

export function PlayerControls({
  connected,
  loop,
  autoplay,
  hasTrack,
  playPending,
  loopPending = false,
  playError,
  onPlay,
  onSelectLoop,
  onToggleAutoplay,
}: PlayerControlsProps) {
  const [query, setQuery] = useState('')

  const submit = async () => {
    const trimmed = query.trim()
    if (trimmed === '' || !connected || playPending) return
    const ok = await onPlay(trimmed)
    if (ok) {
      setQuery('')
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Add track &amp; mode</CardTitle>
        <CardDescription>Search a title or paste any supported link.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
        >
          <div className="relative flex-1">
            <Input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Song name or URL…"
              aria-label="Search or paste a track URL"
              disabled={!connected}
              className={query !== '' ? 'pr-8' : undefined}
            />
            {query !== '' && connected && (
              <button
                type="button"
                onClick={() => setQuery('')}
                aria-label="Clear track query"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded-[3px] p-0.5 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <XIcon aria-hidden="true" className="size-3.5" />
              </button>
            )}
          </div>
          <Button
            type="submit"
            disabled={!connected || query.trim() === '' || playPending}
            className="shrink-0"
          >
            {playPending ? (
              <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
            ) : hasTrack ? (
              <PlusIcon aria-hidden="true" />
            ) : (
              <SearchIcon aria-hidden="true" />
            )}
            {hasTrack ? 'Add to queue' : 'Play'}
          </Button>
        </form>

        {playError && (
          <Alert variant="destructive" role="alert">
            <AlertTitle>Could not play that</AlertTitle>
            <AlertDescription>{playError}</AlertDescription>
          </Alert>
        )}

        <div className="grid gap-2.5 border-t border-separator pt-3 sm:grid-cols-2">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-[3px] border border-separator bg-secondary/40 px-3 py-2.5">
            <div className="flex min-w-0 flex-col gap-0.5">
              <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                <RepeatIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />
                Loop
              </span>
              <span className="text-xs text-muted-foreground">
                Repeat track or entire queue.
              </span>
            </div>
            <div
              role="radiogroup"
              aria-label="Loop mode"
              className="inline-flex rounded-[3px] border border-separator bg-card p-0.5"
            >
              {LOOP_OPTIONS.map((option) => {
                const active = loop === option.mode
                return (
                  <button
                    key={option.mode}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    disabled={!connected || !hasTrack || loopPending}
                    onClick={() => onSelectLoop(option.mode)}
                    className={cn(
                      'rounded-[3px] px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50',
                      active
                        ? 'bg-primary font-semibold text-primary-foreground'
                        : 'text-muted-foreground hover:bg-secondary hover:text-foreground',
                    )}
                  >
                    {option.label}
                  </button>
                )
              })}
            </div>
          </div>

          <div className="flex items-center justify-between gap-3 rounded-[3px] border border-separator bg-secondary/40 px-3 py-2.5">
            <Label htmlFor="music-autoplay-switch" className="flex min-w-0 flex-col gap-0.5">
              <span className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
                <SparklesIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />
                Autoplay
              </span>
              <span className="text-xs font-normal text-muted-foreground">
                Queue similar tracks when the queue ends.
              </span>
            </Label>
            <Switch
              id="music-autoplay-switch"
              checked={autoplay}
              onCheckedChange={() => onToggleAutoplay()}
              disabled={!connected || !hasTrack}
              aria-label="Autoplay similar tracks"
            />
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
