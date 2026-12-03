import {
  LoaderCircleIcon,
  RefreshCwIcon,
  XCircleIcon,
} from 'lucide-react'

import type { StreamRunStatus } from '@/api/stream'
import { useTickingNow } from '@/components/music/use-ticking-now'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import {
  formatSessionDuration,
  formatTotalDuration,
  getBadgeMilestoneProgress,
} from './stream-helpers'

export function StatusBadge({ status }: { status: StreamRunStatus }) {
  switch (status) {
    case 'streaming':
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-2.5 py-0.5 text-xs font-semibold tracking-wider text-white uppercase">
          <span className="relative flex size-2" aria-hidden="true">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-200 opacity-85" />
            <span className="relative inline-flex size-2 rounded-full bg-white" />
          </span>
          LIVE
        </span>
      )
    case 'connecting':
      return (
        <Badge variant="secondary">
          <LoaderCircleIcon aria-hidden="true" className="size-3 animate-spin" />
          Connecting
        </Badge>
      )
    case 'reconnecting':
      return (
        <Badge variant="secondary">
          <RefreshCwIcon aria-hidden="true" className="size-3 animate-spin" />
          Reconnecting
        </Badge>
      )
    case 'error':
      return (
        <Badge variant="destructive">
          <XCircleIcon aria-hidden="true" className="size-3" />
          Error
        </Badge>
      )
    default:
      return <Badge variant="outline">Idle</Badge>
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
  const milestone = getBadgeMilestoneProgress(liveTotalMs)

  return (
    <>
      <div className="mt-2 min-h-7 font-mono text-lg leading-7 font-medium tabular-nums">
        {formatTotalDuration(liveTotalMs)}
      </div>
      <Progress
        value={milestone.percent}
        className="mt-2 h-1.5"
        aria-label={`Streaming badge milestone progress: ${milestone.percent} percent`}
      />
      <p className="mt-1 truncate text-xs text-muted-foreground">{milestone.label}</p>
    </>
  )
}
