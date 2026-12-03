import { useEffect, useId, useMemo, useState, useSyncExternalStore } from 'react'
import { TriangleAlertIcon } from 'lucide-react'
import { Chip } from '@heroui/react'

import { useLatency } from '@/api/home'
import { useSession } from '@/api/session'
import { friendlyErrorMessage } from '@/lib/errors'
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
import { cn } from '@/lib/utils'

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
const PAD = { top: 12, right: 12, bottom: 26, left: 42 }
const PLOT_W = SVG_WIDTH - PAD.left - PAD.right
const PLOT_H = SVG_HEIGHT - PAD.top - PAD.bottom

function computeNiceMax(maxVal: number): number {
  const safeMax = Math.max(40, maxVal * 1.15)
  const magnitude = 10 ** Math.floor(Math.log10(safeMax))
  const normalized = safeMax / magnitude
  const nice = normalized <= 1 ? 1 : normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10
  return nice * magnitude
}

function buildSmoothPath(coords: Array<{ x: number; y: number }>): string {
  if (coords.length === 0) return ''
  if (coords.length === 1) return `M ${coords[0].x} ${coords[0].y}`
  let d = `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)}`
  for (let i = 0; i < coords.length - 1; i++) {
    const p0 = coords[i]
    const p1 = coords[i + 1]
    const midX = ((p0.x + p1.x) / 2).toFixed(1)
    d += ` C ${midX} ${p0.y.toFixed(1)}, ${midX} ${p1.y.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)}`
  }
  return d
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
    const maxVal = points.reduce((acc, p) => Math.max(acc, p.ms), 0)
    const yMax = computeNiceMax(maxVal)
    const yTickCount = 4
    const ticks = Array.from({ length: yTickCount + 1 }, (_, i) => {
      const value = Math.round((yMax / yTickCount) * i)
      const y = PAD.top + PLOT_H - (value / yMax) * PLOT_H
      return { value, y }
    })

    const pts = points.map((p, i) => {
      const ratio = points.length === 1 ? 0.5 : i / (points.length - 1)
      return {
        x: PAD.left + ratio * PLOT_W,
        y: PAD.top + PLOT_H - (Math.min(p.ms, yMax) / yMax) * PLOT_H,
      }
    })

    const base = PAD.top + PLOT_H
    const line = buildSmoothPath(pts)
    const area =
      pts.length > 1
        ? `${line} L ${pts[pts.length - 1].x.toFixed(1)} ${base} L ${pts[0].x.toFixed(1)} ${base} Z`
        : ''

    const maxXTicks = Math.min(points.length, 5)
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

  return (
    <div className="relative min-h-48 w-full flex-1 select-none">
      <svg
        role="img"
        aria-label={summaryLabel}
        viewBox={`0 0 ${SVG_WIDTH} ${SVG_HEIGHT}`}
        className="h-full min-h-48 w-full overflow-visible"
        onPointerMove={handlePointerMove}
        onPointerLeave={() => setHoverIndex(null)}
      >
        <defs>
          <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--chart-2)" stopOpacity={0.22} />
            <stop offset="100%" stopColor="var(--chart-2)" stopOpacity={0.01} />
          </linearGradient>
        </defs>

        {yTicks.map((tick) => (
          <g key={tick.value}>
            <line
              x1={PAD.left}
              y1={tick.y}
              x2={SVG_WIDTH - PAD.right}
              y2={tick.y}
              stroke="var(--border)"
              strokeDasharray="3 3"
              strokeWidth={1}
            />
            <text
              x={PAD.left - 8}
              y={tick.y + 3.5}
              textAnchor="end"
              fill="var(--muted-foreground)"
              fontSize={11}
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
            stroke="var(--chart-2)"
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
            fill="var(--chart-2)"
            stroke="var(--background)"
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
              stroke="var(--muted-foreground)"
              strokeOpacity={0.35}
              strokeDasharray="3 3"
              strokeWidth={1}
            />
            <circle
              cx={activeCoord.x}
              cy={activeCoord.y}
              r={4.5}
              fill="var(--chart-2)"
              stroke="var(--background)"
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
            fontSize={11}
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
          className="pointer-events-none absolute top-2 -translate-x-1/2 rounded-md border border-border bg-card/95 px-2.5 py-1.5 text-xs shadow-md backdrop-blur-sm"
        >
          <div className="font-mono text-[10px] text-muted-foreground">{activePoint.time}</div>
          <div className="mt-0.5 flex items-center gap-1.5 font-mono font-medium tabular-nums">
            <span
              className="size-2 rounded-full"
              style={{ backgroundColor: 'var(--chart-2)' }}
            />
            {activePoint.ms} ms
          </div>
        </div>
      )}
    </div>
  )
}

function ConnectionBadge({ connected }: { connected: boolean }) {
  return (
    <Chip
      color={connected ? 'success' : 'danger'}
      variant="soft"
      size="sm"
      className="gap-1"
    >
      <span
        aria-hidden="true"
        className={cn('size-2 rounded-full', connected ? 'bg-status-online' : 'bg-danger')}
      />
      {connected ? 'Connected' : 'Disconnected'}
    </Chip>
  )
}

function StatBlock({
  label,
  value,
  className,
}: {
  label: string
  value: string
  className?: string
}) {
  return (
    <div className={cn('rounded-md bg-default/60 px-2.5 py-2', className)}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="mt-1 font-mono text-sm font-medium tabular-nums">{value}</dd>
    </div>
  )
}

function MonitorSkeleton() {
  return (
    <div
      aria-busy="true"
      aria-label="Loading latency monitor"
      className="flex flex-1 flex-col gap-3"
    >
      <Skeleton className="min-h-48 w-full flex-1" />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
        {Array.from({ length: 5 }).map((_, index) => (
          <Skeleton
            key={index}
            className={cn('h-12 w-full', index === 4 && 'col-span-2 sm:col-span-2 xl:col-span-1')}
          />
        ))}
      </div>
    </div>
  )
}

export function BotMonitor({ accountKey }: { accountKey?: string | number | null }) {
  const { data: session } = useSession()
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
    <Card className="flex h-full flex-col gap-2 p-3">
      <CardHeader>
        <CardTitle>
          <h2>Bot monitor</h2>
        </CardTitle>
        <CardDescription>Gateway latency sampled every 5 seconds.</CardDescription>
        <CardAction className="flex items-center gap-2">
          {data ? (
            <ConnectionBadge connected={data.connected} />
          ) : (
            <Skeleton className="h-5 w-28 rounded-md" />
          )}
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col">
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
              <Button variant="outline" size="xs" onClick={() => void refetch()}>
                Retry
              </Button>
            </AlertAction>
          </Alert>
        ) : !stats ? (
          <div
            role="status"
            className="flex min-h-48 flex-1 items-center justify-center rounded-md border border-dashed text-sm text-muted-foreground"
          >
            Waiting for the first latency sample…
          </div>
        ) : (
          <div className="flex flex-1 flex-col gap-3">
            <LatencyAreaChart
              points={points}
              summaryLabel={`Gateway latency chart: current ${stats.current} ms, average ${stats.avg} ms, min ${stats.min} ms, max ${stats.max} ms across ${stats.count} samples`}
            />

            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-5">
              <StatBlock label="Current" value={`${stats.current} ms`} />
              <StatBlock label="Average" value={`${stats.avg} ms`} />
              <StatBlock label="Min" value={`${stats.min} ms`} />
              <StatBlock label="Max" value={`${stats.max} ms`} />
              <StatBlock
                label="Samples"
                value={`${stats.count}/${MAX_SAMPLES}`}
                className="col-span-2 sm:col-span-2 xl:col-span-1"
              />
            </dl>
          </div>
        )}
      </CardContent>
    </Card>
  )
}
