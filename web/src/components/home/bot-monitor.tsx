import {
  useEffect,
  useId,
  useMemo,
  useState,
  useSyncExternalStore,
  type KeyboardEvent,
} from 'react'
import { TriangleAlertIcon } from 'lucide-react'

import { useLatency } from '@/api/home'
import { useSession } from '@/api/session'
import { useLiveStreamState } from '@/hooks/use-live-events'
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { StatusPill } from '@/components/ui/status-badge'
import { friendlyErrorMessage } from '@/lib/errors'

const MAX_SAMPLES = 60

interface LatencyPoint {
  time: string
  ms: number
}

const EMPTY_POINTS: LatencyPoint[] = []

// Persist per-account latency history across route changes so navigating away
// and returning to Home does not reset the 60-sample chart back to 1/60.
const latencyHistoryByAccount = new Map<string, LatencyPoint[]>()
const lastSampleUpdatedAtByAccount = new Map<string, number>()
const latencyStoreListeners = new Set<() => void>()

function subscribeLatencyHistory(listener: () => void) {
  latencyStoreListeners.add(listener)
  return () => {
    latencyStoreListeners.delete(listener)
  }
}

function getLatencyHistory(historyKey: string): LatencyPoint[] {
  return latencyHistoryByAccount.get(historyKey) ?? EMPTY_POINTS
}

function recordLatencySample(historyKey: string, latencyMs: number, updatedAt: number) {
  if (
    !Number.isFinite(latencyMs) ||
    updatedAt <= 0 ||
    lastSampleUpdatedAtByAccount.get(historyKey) === updatedAt
  ) {
    return
  }
  const existing = latencyHistoryByAccount.get(historyKey) ?? EMPTY_POINTS
  const point: LatencyPoint = {
    time: axisTimeFormat.format(updatedAt),
    ms: Math.max(0, latencyMs),
  }
  const combined = existing.concat(point)
  const next =
    combined.length > MAX_SAMPLES ? combined.slice(combined.length - MAX_SAMPLES) : combined

  latencyHistoryByAccount.set(historyKey, next)
  lastSampleUpdatedAtByAccount.set(historyKey, updatedAt)
  for (const listener of latencyStoreListeners) listener()
}

const axisTimeFormat = new Intl.DateTimeFormat('en-US', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
})

const SVG_WIDTH = 600
const SVG_HEIGHT = 192
const PAD = { top: 12, right: 12, bottom: 28, left: 44 }
const PLOT_W = SVG_WIDTH - PAD.left - PAD.right
const PLOT_H = SVG_HEIGHT - PAD.top - PAD.bottom

function computeNiceMax(maxVal: number): number {
  const safeMax = Number.isFinite(maxVal) ? Math.max(40, maxVal * 1.15) : 40
  const magnitude = 10 ** Math.floor(Math.log10(safeMax))
  const normalized = safeMax / magnitude
  const nice = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10
  return nice * magnitude
}

function buildSharpPath(coords: Array<{ x: number; y: number }>): string {
  if (coords.length === 0) return ''
  if (coords.length === 1) return `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`
  return coords
    .map((pt, index) => `${index === 0 ? 'M' : 'L'} ${pt.x.toFixed(1)} ${pt.y.toFixed(1)}`)
    .join(' ')
}

function LatencyAreaChart({
  points,
  summaryLabel,
}: {
  points: LatencyPoint[]
  summaryLabel: string
}) {
  const gradientId = useId()
  const [hoverIndex, setHoverIndex] = useState<number | null>(null)

  const { coords, linePath, areaPath, yTicks, xTickIndices, baselineY } = useMemo(() => {
    const maxVal = points.reduce(
      (acc, p) => (Number.isFinite(p.ms) ? Math.max(acc, p.ms) : acc),
      0,
    )
    const yMax = computeNiceMax(maxVal)
    const yTickCount = 4
    const ticks = Array.from({ length: yTickCount + 1 }, (_, i) => {
      const value = Math.round((yMax / yTickCount) * i)
      const y = PAD.top + PLOT_H - (value / yMax) * PLOT_H
      return { value, y }
    })

    const pts = points.map((p, i) => {
      const ratio = points.length === 1 ? 0.5 : i / (points.length - 1)
      const safeMs = Number.isFinite(p.ms) ? Math.max(0, p.ms) : 0
      return {
        x: PAD.left + ratio * PLOT_W,
        y: PAD.top + PLOT_H - (Math.min(safeMs, yMax) / yMax) * PLOT_H,
      }
    })

    const base = PAD.top + PLOT_H
    const line = buildSharpPath(pts)
    const area =
      pts.length > 1
        ? `${line} L ${pts[pts.length - 1].x.toFixed(1)} ${base} L ${pts[0].x.toFixed(1)} ${base} Z`
        : ''

    const maxXTicks = Math.min(points.length, 4)
    const xIndices: number[] = []
    if (maxXTicks === 1) {
      xIndices.push(0)
    } else if (maxXTicks > 1) {
      for (let i = 0; i < maxXTicks; i++) {
        xIndices.push(Math.round((i * (points.length - 1)) / (maxXTicks - 1)))
      }
    }

    return {
      coords: pts,
      linePath: line,
      areaPath: area,
      yTicks: ticks,
      xTickIndices: xIndices,
      baselineY: base,
    }
  }, [points])

  const clampedHover =
    hoverIndex !== null && hoverIndex >= 0 && hoverIndex < points.length ? hoverIndex : null
  const activePoint = clampedHover !== null ? points[clampedHover] : null
  const activeCoord = clampedHover !== null ? coords[clampedHover] : null

  function handlePointerMove(event: React.PointerEvent<SVGSVGElement>) {
    if (points.length === 0) return
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.width <= 0) return
    const svgX = ((event.clientX - rect.left) / rect.width) * SVG_WIDTH
    const ratio = Math.max(0, Math.min(1, (svgX - PAD.left) / PLOT_W))
    setHoverIndex(points.length === 1 ? 0 : Math.round(ratio * (points.length - 1)))
  }

  function handleKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if (points.length === 0) return
    switch (event.key) {
      case 'ArrowLeft':
        event.preventDefault()
        setHoverIndex((prev) => {
          if (prev === null) return points.length - 1
          const base = Math.min(points.length - 1, prev)
          return Math.max(0, base - 1)
        })
        break
      case 'ArrowRight':
        event.preventDefault()
        setHoverIndex((prev) => {
          if (prev === null) return 0
          const base = Math.min(points.length - 1, prev)
          return Math.min(points.length - 1, base + 1)
        })
        break
      case 'Home':
        event.preventDefault()
        setHoverIndex(0)
        break
      case 'End':
        event.preventDefault()
        setHoverIndex(points.length - 1)
        break
      case 'Escape':
        event.preventDefault()
        setHoverIndex(null)
        break
    }
  }

  return (
    <div
      tabIndex={0}
      role="application"
      aria-label={`${summaryLabel}. Use left and right arrow keys to inspect individual samples.`}
      onFocus={() => {
        if (hoverIndex === null && points.length > 0) {
          setHoverIndex(points.length - 1)
        }
      }}
      onBlur={() => setHoverIndex(null)}
      onKeyDown={handleKeyDown}
      className="relative h-36 w-full select-none rounded-[3px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring sm:h-56"
    >
      <span className="sr-only" aria-live="polite">
        {activePoint ? `${activePoint.time}: ${activePoint.ms} ms` : ''}
      </span>

      <svg
        aria-hidden="true"
        viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
        className="h-full w-full overflow-visible"
        onPointerMove={handlePointerMove}
        onPointerLeave={() => setHoverIndex(null)}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--info)" stopOpacity={0.18} />
            <stop offset="100%" stopColor="var(--info)" stopOpacity={0.01} />
          </linearGradient>
        </defs>

        {yTicks.map((tick, index) => (
          <g key={tick.value}>
            <line
              x1={PAD.left}
              y1={tick.y}
              x2={SVG_WIDTH - PAD.right}
              y2={tick.y}
              stroke={index === 0 ? 'var(--border)' : 'var(--separator)'}
              strokeWidth={1}
            />
            <text
              x={PAD.left - 8}
              y={tick.y + 4.5}
              textAnchor="end"
              fill="var(--muted-foreground)"
              fontSize={13}
              fontWeight={500}
              className="font-mono tabular-nums"
            >
              {tick.value}
            </text>
          </g>
        ))}

        {areaPath && <path d={areaPath} fill={`url(#${gradientId})`} />}
        {linePath && (
          <path
            d={linePath}
            fill="none"
            stroke="var(--info)"
            strokeWidth={2}
            strokeLinejoin="round"
            strokeLinecap="round"
          />
        )}

        {points.length === 1 && coords[0] && (
          <circle
            cx={coords[0].x}
            cy={coords[0].y}
            r={4}
            fill="var(--info)"
            stroke="var(--card)"
            strokeWidth={2}
          />
        )}

        {activeCoord && (
          <g>
            <line
              x1={activeCoord.x}
              y1={PAD.top}
              x2={activeCoord.x}
              y2={baselineY}
              stroke="var(--info)"
              strokeOpacity={0.45}
              strokeDasharray="3 3"
              strokeWidth={1.25}
            />
            <circle
              cx={activeCoord.x}
              cy={activeCoord.y}
              r={4.5}
              fill="var(--info)"
              stroke="var(--card)"
              strokeWidth={2}
            />
          </g>
        )}

        {xTickIndices.map((idx) => (
          <text
            key={idx}
            x={coords[idx].x}
            y={SVG_HEIGHT - 6}
            textAnchor={
              idx === 0 && xTickIndices.length > 1
                ? 'start'
                : idx === points.length - 1 && xTickIndices.length > 1
                  ? 'end'
                  : 'middle'
            }
            fill="var(--muted-foreground)"
            fontSize={13}
            fontWeight={500}
            className="font-mono tabular-nums"
          >
            {points[idx].time}
          </text>
        ))}
      </svg>

      {activePoint && activeCoord && (
        <div
          aria-hidden="true"
          style={{
            left: `${Math.min(82, Math.max(18, (activeCoord.x / SVG_WIDTH) * 100))}%`,
          }}
          className="pointer-events-none absolute top-2 -translate-x-1/2 rounded-[3px] border border-border bg-popover px-2.5 py-1.5 text-xs text-popover-foreground shadow-[0_4px_12px_rgba(17,19,21,0.12)]"
        >
          <div className="font-mono text-xs text-muted-foreground tabular-nums">
            {activePoint.time}
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 font-mono text-xs font-semibold tabular-nums text-foreground">
            <span className="size-2 shrink-0 rounded-[1px] bg-info" />
            {activePoint.ms} ms
          </div>
        </div>
      )}
    </div>
  )
}

function StatBlock({ label, value }: { label: string; value: string }) {
  return (
    <div className="px-3 py-2">
      <dt className="text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">
        {value}
      </dd>
    </div>
  )
}

function MonitorSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading latency monitor"
      className="flex flex-col gap-3"
    >
      <Skeleton className="h-36 w-full rounded-[3px] sm:h-56" />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <Skeleton key={index} className="h-12 w-full rounded-[3px]" />
        ))}
      </div>
    </div>
  )
}

export function BotMonitor({ accountKey }: { accountKey?: string | number | null }) {
  const { data: session } = useSession()
  const streamState = useLiveStreamState()
  const isSseLive = streamState === 'live'
  const activeAccount = session?.status === 'authenticated' ? session.data.activeAccount : null
  const { data, dataUpdatedAt, isPending, isError, error, refetch } = useLatency(activeAccount)
  const historyKey = String(accountKey ?? activeAccount ?? 'default')

  const points = useSyncExternalStore(
    subscribeLatencyHistory,
    () => getLatencyHistory(historyKey),
    () => EMPTY_POINTS,
  )

  useEffect(() => {
    if (!data || dataUpdatedAt <= 0) return
    recordLatencySample(historyKey, data.latency, dataUpdatedAt)
  }, [historyKey, data, dataUpdatedAt])

  const stats = useMemo(() => {
    if (points.length === 0) return null
    const values = points.map((point) => point.ms)
    const sum = values.reduce((total, value) => total + value, 0)
    return {
      current: values[values.length - 1],
      avg: Math.round(sum / values.length),
      min: Math.min(...values),
      max: Math.max(...values),
      count: points.length,
    }
  }, [points])

  return (
    <Card className="flex flex-col gap-0 overflow-hidden p-0">
      <CardHeader className="border-b border-separator px-4 py-3">
        <CardTitle as="h2">Bot monitor</CardTitle>
        <CardDescription>
          {isSseLive ? 'Live stream via SSE.' : 'Gateway latency sampled every 5 seconds.'}
        </CardDescription>
        <CardAction className="flex flex-wrap items-center justify-start gap-2 sm:justify-end">
          {isSseLive && (
            <span
              title="Connected to real-time SSE telemetry stream"
              className="inline-flex items-center gap-1.5 rounded-[3px] border border-border bg-secondary px-2 py-0.5 font-mono text-xs font-medium text-foreground select-none"
            >
              <span aria-hidden="true" className="size-1.5 rounded-[1px] bg-status-online" />
              SSE
            </span>
          )}
          {data ? (
            <StatusPill
              tone={data.connected ? 'online' : 'dnd'}
              label={data.connected ? 'Connected' : 'Disconnected'}
            />
          ) : (
            <Skeleton className="h-5 w-24 rounded-[3px]" />
          )}
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col p-4">
        {isPending && points.length === 0 ? (
          <MonitorSkeleton />
        ) : isError && points.length === 0 ? (
          <Alert variant="destructive">
            <TriangleAlertIcon aria-hidden="true" />
            <AlertTitle>Telemetry unavailable</AlertTitle>
            <AlertDescription>
              {friendlyErrorMessage(error, 'Could not reach the latency endpoint.')}
            </AlertDescription>
            <AlertAction>
              <Button variant="outline" size="sm" onClick={() => void refetch()}>
                Retry
              </Button>
            </AlertAction>
          </Alert>
        ) : !stats ? (
          <div
            role="status"
            className="flex h-36 items-center justify-center rounded-[3px] border border-dashed border-border bg-secondary/30 text-xs font-medium text-muted-foreground sm:h-56"
          >
            Waiting for the first latency sample…
          </div>
        ) : (
          <div className="flex flex-col gap-3">
            <LatencyAreaChart
              points={points}
              summaryLabel={`Gateway latency chart: current ${stats.current} ms, average ${stats.avg} ms, min ${stats.min} ms, max ${stats.max} ms across ${stats.count} samples`}
            />

            <dl className="grid grid-cols-2 rounded-[3px] border border-separator bg-secondary/40 sm:grid-cols-4 [&>*]:border-separator [&>*:nth-child(even)]:border-l [&>*:nth-child(n+3)]:border-t sm:[&>*:nth-child(n+3)]:border-t-0 sm:[&>*:not(:first-child)]:border-l">
              <StatBlock label="Current" value={`${stats.current} ms`} />
              <StatBlock label="Avg" value={`${stats.avg} ms`} />
              <StatBlock label="Min / Max" value={`${stats.min} / ${stats.max} ms`} />
              <StatBlock label="Samples" value={`${stats.count}/${MAX_SAMPLES}`} />
            </dl>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
