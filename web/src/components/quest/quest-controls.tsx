import { LoaderCircleIcon, PlayIcon, SquareIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'

interface QuestControlsProps {
  onStart: () => void
  onStop: () => void
  startPending: boolean
  stopPending: boolean
  /** Whether the active account is currently running quests. */
  isRunning?: boolean
}

/** Primary quest run actions for the active account. */
export function QuestControls({
  onStart,
  onStop,
  startPending,
  stopPending,
  isRunning = false,
}: QuestControlsProps) {
  const busy = startPending || stopPending

  return (
    <div
      className="flex flex-wrap items-center gap-2"
      role="group"
      aria-label="Quest watcher controls"
    >
      <Button
        type="button"
        size="sm"
        onClick={onStart}
        disabled={busy || isRunning}
        aria-label="Start quests for active account"
      >
        {startPending ? (
          <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
        ) : (
          <PlayIcon aria-hidden="true" />
        )}
        Start Quests
      </Button>
      <Button
        type="button"
        size="sm"
        variant={isRunning ? 'destructive' : 'outline'}
        onClick={onStop}
        disabled={busy || !isRunning}
        aria-label="Stop quests for active account"
      >
        {stopPending ? (
          <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
        ) : (
          <SquareIcon aria-hidden="true" />
        )}
        Stop
      </Button>
    </div>
  )
}
