import type { ReactNode } from 'react'
import { CpuIcon, HardDriveIcon, MemoryStickIcon, RotateCwIcon, ServerIcon } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { useSysinfo, type OpsProcessInfo } from '@/api/ops'
import { formatBytes, formatDuration } from '@/lib/format'
import { friendlyErrorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'

function clampPercent(value: number | undefined): number | undefined {
  if (value === undefined || !Number.isFinite(value)) return undefined
  return Math.min(100, Math.max(0, value))
}

/** Value color by utilization: neutral below 80%, warning at 80%, danger at 95%. */
function usageTone(percent: number): string {
  if (percent >= 95) return 'text-danger'
  if (percent >= 80) return 'text-warning'
  return ''
}

function StatCard({
  label,
  icon: Icon,
  children,
}: {
  label: string
  icon: typeof CpuIcon
  children?: ReactNode
}) {
  return (
    <Card size="sm">
      <h2 className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Icon aria-hidden="true" className="size-3.5" />
        {label}
      </h2>
      {children}
    </Card>
  )
}

function UsageCard({
  label,
  icon: Icon,
  percent,
  detail,
}: {
  label: string
  icon: typeof CpuIcon
  /** Undefined when the backend did not report a value — rendered as "—". */
  percent: number | undefined
  detail: string
}) {
  return (
    <Card size="sm">
      <h2 className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Icon aria-hidden="true" className="size-3.5" />
        {label}
      </h2>
      <p
        className={cn(
          'text-xl font-semibold tabular-nums',
          percent !== undefined && usageTone(percent),
        )}
      >
        {percent === undefined ? '—' : `${percent.toFixed(1)}%`}
      </p>
      {percent !== undefined ? (
        <Progress value={percent} aria-label={`${label} utilization`} />
      ) : (
        <p className="text-xs text-muted-foreground">Unknown</p>
      )}
      <p className="truncate text-xs text-muted-foreground" title={detail}>
        {detail}
      </p>
    </Card>
  )
}

export function SysinfoCards({ process }: { process?: OpsProcessInfo } = {}) {
  const query = useSysinfo()

  if (query.isPending) {
    return (
      <div
        className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
        aria-busy="true"
        aria-label="Loading system info"
      >
        {Array.from({ length: 4 }, (_, index) => (
          <Skeleton key={index} className="h-[118px] rounded-lg" />
        ))}
      </div>
    )
  }

  if (query.isError || !query.data) {
    return (
      <div>
        <Alert variant="destructive">
          <AlertTitle>Failed to load system info</AlertTitle>
          <AlertDescription>
            {query.isError ? friendlyErrorMessage(query.error, 'No data returned.') : 'No data returned.'}
          </AlertDescription>
        </Alert>
        <Button variant="outline" size="sm" className="mt-3" onClick={() => query.refetch()}>
          <RotateCwIcon aria-hidden="true" data-icon="inline-start" />
          Retry
        </Button>
      </div>
    )
  }

  const cpu = query.data.cpu
  const ram = query.data.ram
  const disk = query.data.disk
  const os = query.data.os

  return (
    <section aria-label="System resources" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <UsageCard
        label="CPU load"
        icon={CpuIcon}
        percent={clampPercent(cpu?.usage)}
        detail={`${cpu?.brand ?? 'Unknown CPU'} · ${cpu?.cores ?? '?'} cores`}
      />
      <UsageCard
        label="Memory"
        icon={MemoryStickIcon}
        percent={clampPercent(ram?.percent)}
        detail={`${formatBytes(ram?.used)} used of ${formatBytes(ram?.total)}`}
      />
      <UsageCard
        label="Disk"
        icon={HardDriveIcon}
        percent={clampPercent(disk?.percent)}
        detail={`${formatBytes(disk?.used)} used · ${formatBytes(disk?.free)} free`}
      />
      <StatCard label="Host" icon={ServerIcon}>
        <dl className="space-y-1.5">
          <div>
            <dt className="sr-only">Platform</dt>
            <dd className="truncate text-sm font-medium capitalize">
              {os?.platform ?? 'unknown'}
              {os?.distro ? ` · ${os.distro}` : ''}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">Process uptime</dt>
            <dd className="text-sm font-medium tabular-nums">
              {formatDuration(os?.uptime ?? process?.uptimeSeconds)}
            </dd>
          </div>
          {process?.memory && (
            <div className="border-t pt-1.5">
              <dt className="text-xs text-muted-foreground">Node memory</dt>
              <dd className="flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-xs tabular-nums">
                <span>RSS {formatBytes(process.memory.rss)}</span>
                <span aria-hidden="true" className="text-muted-foreground">·</span>
                <span>Heap {formatBytes(process.memory.heapUsed)}</span>
              </dd>
            </div>
          )}
        </dl>
      </StatCard>
    </section>
  )
}
