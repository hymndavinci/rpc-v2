import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { Area, AreaChart, CartesianGrid, XAxis, YAxis } from 'recharts'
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
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from '@/components/ui/chart'
import type { ChartConfig } from '@/components/ui/chart'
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
  if (updatedAt <= 0 || lastSampleUpdatedAtByAccount.get(historyKey) === updatedAt) {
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

const chartConfig = {
  ms: { label: 'Latency (ms)', color: 'var(--chart-2)' },
} satisfies ChartConfig

const axisTimeFormat = new Intl.DateTimeFormat('en-US', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
})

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
            <ChartContainer config={chartConfig} className="aspect-auto min-h-48 w-full flex-1">
              <AreaChart data={points} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                <XAxis
                  dataKey="time"
                  tickLine={false}
                  axisLine={false}
                  tickMargin={8}
                  minTickGap={40}
                  tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                />
                <YAxis
                  width={44}
                  tickLine={false}
                  axisLine={false}
                  tickCount={5}
                  domain={[0, 'auto']}
                  tick={{ fontSize: 11, fill: 'var(--muted-foreground)' }}
                />
                <ChartTooltip
                  content={<ChartTooltipContent indicator="line" />}
                  cursor={{ stroke: 'var(--muted-foreground)', strokeOpacity: 0.3 }}
                />
                <Area
                  dataKey="ms"
                  type="monotone"
                  stroke="var(--color-ms)"
                  strokeWidth={2}
                  fill="var(--color-ms)"
                  fillOpacity={0.08}
                  isAnimationActive={false}
                  activeDot={{ r: 4, strokeWidth: 2, stroke: 'var(--background)' }}
                />
              </AreaChart>
            </ChartContainer>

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
