import { CircleAlertIcon, CircleDashedIcon, RotateCwIcon } from 'lucide-react'
import { Chip } from '@heroui/react'

import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { useWorkerHealth } from '@/api/worker'
import { formatDuration, formatMb } from '@/lib/format'
import { cn } from '@/lib/utils'

function HealthBadge({ state }: { state: 'healthy' | 'unconfigured' | 'down' }) {
  if (state === 'healthy') {
    return (
      <Chip color="success" variant="soft" size="sm" aria-label="Worker status: healthy">
        <span className="relative flex size-2" aria-hidden="true">
          <span className="absolute inline-flex size-full rounded-full bg-success opacity-75 motion-safe:animate-ping" />
          <span className="relative inline-flex size-2 rounded-full bg-success" />
        </span>
        Healthy
      </Chip>
    )
  }
  if (state === 'unconfigured') {
    return (
      <Chip color="warning" variant="soft" size="sm" aria-label="Worker status: unconfigured">
        <CircleDashedIcon aria-hidden="true" className="size-3.5" />
        Unconfigured
      </Chip>
    )
  }
  return (
    <Chip color="danger" variant="soft" size="sm" aria-label="Worker status: down">
      <CircleAlertIcon aria-hidden="true" className="size-3.5" />
      Down
    </Chip>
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
            <Skeleton className="h-5 w-20 rounded-4xl" aria-hidden="true" />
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
            <dl className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-4">
              <div>
                <dt className="text-xs text-muted-foreground">Uptime</dt>
                <dd className="text-sm font-medium tabular-nums">
                  {formatDuration(healthyData.uptime)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Active / max jobs</dt>
                <dd className="text-sm font-medium tabular-nums">
                  {active}/{maxConcurrent ?? '—'}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Waiting / storage</dt>
                <dd className="text-sm font-medium tabular-nums">
                  {waiting} · {formatMb(healthyData.storage?.usedMb)}
                </dd>
              </div>
              <div>
                <dt className="text-xs text-muted-foreground">Memory (RSS)</dt>
                <dd className="text-sm font-medium tabular-nums">
                  {formatMb(healthyData.memory?.rssMb)}
                </dd>
              </div>
            </dl>

            {hasCapacity && (
              <div className="space-y-1.5 border-t pt-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-muted-foreground">Concurrency utilization</span>
                  <span className="font-mono tabular-nums text-muted-foreground">
                    <span className={cn('font-medium text-foreground', utilization >= 100 && 'text-warning')}>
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
