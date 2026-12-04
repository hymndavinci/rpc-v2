import type { ReactNode } from 'react'
import {
  ClockIcon,
  GaugeIcon,
  ServerIcon,
  TerminalIcon,
  TriangleAlertIcon,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

import { useLatency } from '@/api/home'
import { useSession } from '@/api/session'
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { friendlyErrorMessage } from '@/lib/errors'
import { formatNumber, formatUptime } from '@/lib/format'

import { StatusBadge } from './status-badge'

interface TelemetryCellProps {
  icon: LucideIcon
  label: string
  value: ReactNode
  subtext: string
}

function TelemetryCell({ icon: Icon, label, value, subtext }: TelemetryCellProps) {
  return (
    <div className="flex min-w-0 flex-col justify-between gap-1.5 px-3 py-3 sm:px-4 sm:py-3.5">
      <div className="flex items-center gap-1.5">
        <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
        <span className="truncate text-xs font-medium text-muted-foreground">{label}</span>
      </div>
      <div className="flex min-h-7 flex-wrap items-center gap-1.5 font-mono text-lg font-bold leading-none tracking-tight tabular-nums text-foreground sm:gap-2 sm:text-xl">
        {value}
      </div>
      <p className="min-h-4 truncate text-xs text-muted-foreground" title={subtext}>
        {subtext}
      </p>
    </div>
  )
}

function ValueSkeleton({ className }: { className?: string }) {
  return <Skeleton className={className ?? 'h-6 w-20 rounded-[3px]'} />
}

export function KpiGrid() {
  const { data: session } = useSession()
  const {
    data: latency,
    isPending,
    isError,
    error,
    refetch,
  } = useLatency(session?.status === 'authenticated' ? session.data.activeAccount : null)

  const sessionData = session?.status === 'authenticated' ? session.data : null

  return (
    <section aria-label="Key metrics" className="space-y-3">
      {isError && (
        <Alert variant="destructive">
          <TriangleAlertIcon aria-hidden="true" />
          <AlertTitle>Live metrics unavailable</AlertTitle>
          <AlertDescription>
            {friendlyErrorMessage(error, 'Could not load gateway telemetry.')}
          </AlertDescription>
          <AlertAction>
            <Button variant="outline" size="sm" onClick={() => void refetch()}>
              Retry
            </Button>
          </AlertAction>
        </Alert>
      )}

      <Card className="gap-0 overflow-hidden p-0">
        <div className="grid grid-cols-2 lg:grid-cols-4 [&>*]:border-separator [&>*:nth-child(even)]:border-l [&>*:nth-child(n+3)]:border-t lg:[&>*:nth-child(n+3)]:border-t-0 lg:[&>*:not(:first-child)]:border-l">
          <TelemetryCell
            icon={GaugeIcon}
            label="Gateway latency"
            value={
              isPending ? (
                <ValueSkeleton />
              ) : (
                <>
                  <span>
                    {latency && latency.latency >= 0 ? formatNumber(latency.latency) : '—'}
                    <span className="ml-1 font-sans text-xs font-medium text-muted-foreground">
                      ms
                    </span>
                  </span>
                  <StatusBadge status={latency?.status} />
                </>
              )
            }
            subtext={latency?.customStatus || 'Active account gateway'}
          />
          <TelemetryCell
            icon={ClockIcon}
            label="Uptime"
            value={isPending ? <ValueSkeleton /> : formatUptime(latency?.uptime)}
            subtext="Current gateway session"
          />
          <TelemetryCell
            icon={ServerIcon}
            label="Servers"
            value={
              isPending ? (
                <ValueSkeleton />
              ) : (
                formatNumber(latency?.guilds ?? sessionData?.guildCount)
              )
            }
            subtext="Servers connected"
          />
          <TelemetryCell
            icon={TerminalIcon}
            label="Commands"
            value={
              isPending ? (
                <ValueSkeleton />
              ) : (
                formatNumber(latency?.commands ?? sessionData?.commandCount)
              )
            }
            subtext="Registered commands"
          />
        </div>
      </Card>
    </section>
  )
}
