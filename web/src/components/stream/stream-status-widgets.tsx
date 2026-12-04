import type { StreamRunStatus } from '@/api/stream'
import { useTickingNow } from '@/components/music/use-ticking-now'
import { Progress } from '@/components/ui/progress'
import { StatusPill } from '@/components/ui/status-badge'
import { cn } from '@/lib/utils'
import {
  BADGE_MILESTONE_HOURS,
  formatSessionDuration,
  formatTotalDuration,
  getBadgeMilestoneProgress,
} from './stream-helpers'

export function StatusBadge({ status }: { status: StreamRunStatus }) {
  switch (status) {
    case 'streaming':
      return <StatusPill tone="online" label="Live" pulse />
    case 'connecting':
      return <StatusPill tone="idle" label="Connecting" pulse />
    case 'reconnecting':
      return <StatusPill tone="idle" label="Reconnecting" pulse />
    case 'error':
      return <StatusPill tone="dnd" label="Error" />
    default:
      return <StatusPill tone="offline" label="Offline" />
  }
}

export function SessionDurationText({
  isStreaming,
  sessionElapsedMs,
  dataUpdatedAt,
}: {
  isStreaming: boolean
  sessionElapsedMs: number
  dataUpdatedAt: number
}) {
  const tickNow = useTickingNow(isStreaming)
  const tickDelta =
    isStreaming && dataUpdatedAt > 0 ? Math.max(0, tickNow - dataUpdatedAt) : 0
  const liveSessionMs = isStreaming ? sessionElapsedMs + tickDelta : sessionElapsedMs
  return <>{formatSessionDuration(liveSessionMs)}</>
}

export function TotalStreamedText({
  isStreaming,
  totalStreamMs,
  dataUpdatedAt,
}: {
  isStreaming: boolean
  totalStreamMs: number
  dataUpdatedAt: number
}) {
  const tickNow = useTickingNow(isStreaming)
  const tickDelta =
    isStreaming && dataUpdatedAt > 0 ? Math.max(0, tickNow - dataUpdatedAt) : 0
  const liveTotalMs = isStreaming ? totalStreamMs + tickDelta : totalStreamMs
  const totalHours = Math.max(0, liveTotalMs / 3_600_000)
  const milestone = getBadgeMilestoneProgress(liveTotalMs)

  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="font-mono text-2xl leading-none font-bold tracking-tight text-foreground tabular-nums">
          {formatTotalDuration(liveTotalMs)}
        </div>
        <span className="rounded-[3px] border border-separator bg-secondary px-2 py-0.5 font-mono text-xs font-medium text-foreground">
          {milestone.label}
        </span>
      </div>
      <Progress
        value={milestone.percent}
        className="h-2.5"
        aria-label={`Streaming badge milestone progress: ${milestone.percent} percent`}
      />
      <div
        className="flex flex-wrap items-center gap-1.5"
        aria-label="Stream milestone tiers from 12 hours to 1000 hours"
      >
        {BADGE_MILESTONE_HOURS.map((tier) => {
          const unlocked = totalHours >= tier
          return (
            <span
              key={tier}
              className={cn(
                'rounded-[3px] border px-1.5 py-0.5 font-mono text-xs font-medium tabular-nums',
                unlocked
                  ? 'border-primary bg-primary font-semibold text-primary-foreground'
                  : 'border-separator bg-secondary/50 text-muted-foreground',
              )}
            >
              {tier}h
            </span>
          )
        })}
      </div>
    </div>
  )
}
