import { RotateCwIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { StatusPill } from '@/components/ui/status-badge'
import { useWorkerHealth } from '@/api/worker'
import { formatDuration, formatMb } from '@/lib/format'
import { cn } from '@/lib/utils'

function HealthBadge({ state }: { state: 'healthy' | 'unconfigured' | 'down' }) {
  if (state === 'healthy') {
    return (
      <StatusPill
        tone="online"
        label="Healthy"
        pulse
        aria-label="Worker status: healthy"
      />
    )
  }
  if (state === 'unconfigured') {
    return (
      <StatusPill
        tone="idle"
        label="Unconfigured"
        aria-label="Worker status: unconfigured"
      />
    )
  }
  return (
    <StatusPill
      tone="dnd"
      label="Down"
      aria-label="Worker status: down"
    />
  )
}

export function WorkerHealthCard() {
  const query = useWorkerHealth()
  const state = query.isError ? 'down' : (query.data?.state ?? 'down')

  const healthyData = query.data?.state === 'healthy' ? query.data.data : null
  const active = healthyData?.queue?.active ?? 0
  const maxConcurrent = healthyData?.queue?.maxConcurrent
  const waiting = healthyData?.queue?.waiting ?? 0
  const hasCapacity = typeof maxConcurrent === 'number' && maxConcurrent > 0
  const utilization = hasCapacity ? Math.min(100, Math.round((active / maxConcurrent) * 100)) : 0

  return (
    <Card role="region" aria-label="Worker server health">
      <CardHeader>
        <CardTitle>Worker server</CardTitle>
        <CardAction>
          {query.isPending ? (
            <Skeleton className="h-6 w-24 rounded-[3px]" aria-hidden="true" />
          ) : (
            <HealthBadge state={state} />
          )}
        </CardAction>
      </CardHeader>

      <CardContent>
        {query.isPending ? (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-4" aria-busy="true" aria-label="Loading health details">
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
            <Skeleton className="h-9 w-full" />
          </div>
        ) : healthyData ? (
          <div className="space-y-3">
            <dl className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              <div className="min-w-0 rounded-[3px] border border-separator bg-secondary/40 px-3 py-2">
                <dt className="text-xs font-medium text-muted-foreground">
                  Uptime
                </dt>
                <dd className="mt-0.5 truncate font-mono text-sm font-bold tabular-nums sm:text-base">
                  {formatDuration(healthyData.uptime)}
                </dd>
              </div>
              <div className="min-w-0 rounded-[3px] border border-separator bg-secondary/40 px-3 py-2">
                <dt className="text-xs font-medium text-muted-foreground">
                  Active / max jobs
                </dt>
                <dd className="mt-0.5 truncate font-mono text-sm font-bold tabular-nums sm:text-base">
                  {active}/{maxConcurrent ?? '—'}
                </dd>
              </div>
              <div className="min-w-0 rounded-[3px] border border-separator bg-secondary/40 px-3 py-2">
                <dt className="text-xs font-medium text-muted-foreground">
                  Waiting / storage
                </dt>
                <dd className="mt-0.5 truncate font-mono text-sm font-bold tabular-nums sm:text-base">
                  {waiting} · {formatMb(healthyData.storage?.usedMb)}
                </dd>
              </div>
              <div className="min-w-0 rounded-[3px] border border-separator bg-secondary/40 px-3 py-2">
                <dt className="text-xs font-medium text-muted-foreground">
                  Memory (RSS)
                </dt>
                <dd className="mt-0.5 truncate font-mono text-sm font-bold tabular-nums sm:text-base">
                  {formatMb(healthyData.memory?.rssMb)}
                </dd>
              </div>
            </dl>

            {hasCapacity && (
              <div className="space-y-1.5 border-t border-separator pt-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-medium text-muted-foreground">
                    Concurrency utilization
                  </span>
                  <span className="font-mono tabular-nums text-muted-foreground">
                    <span className={cn('font-bold text-foreground', utilization >= 100 && 'text-warning-text')}>
                      {utilization}%
                    </span>
                    {' · '}
                    {active}/{maxConcurrent} active
                    {waiting > 0 ? ` · ${waiting} queued` : ''}
                  </span>
                </div>
                <Progress
                  value={utilization}
                  aria-label="Worker concurrency utilization"
                />
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-xl text-[13px] leading-relaxed text-muted-foreground">
              {query.data && query.data.state !== 'healthy'
                ? query.data.message
                : 'Health check failed.'}
            </p>
            {state === 'down' && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={query.isFetching}
                onClick={() => void query.refetch()}
              >
                <RotateCwIcon
                  aria-hidden="true"
                  data-icon="inline-start"
                  className={query.isFetching ? 'animate-spin' : undefined}
                />
                Retry
              </Button>
            )}
          </div>
        )}
      </CardContent>
    </Card>
  )
}
