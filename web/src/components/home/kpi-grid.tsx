import type { ReactNode } from 'react'
import {
  ClockIcon,
  GaugeIcon,
  ServerIcon,
  TerminalIcon,
  TriangleAlertIcon,
} from 'lucide-react'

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
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'
import type { LucideIcon } from 'lucide-react'

import { formatNumber, formatUptime } from '@/lib/format'
import { StatusBadge } from './status-badge'

interface KpiCardProps {
  icon: LucideIcon
  label: string
  value: ReactNode
  hint?: string
  /** Primary card: larger, accent icon, spans wider. Everything else stays secondary. */
  primary?: boolean
  className?: string
}

function KpiCard({ icon: Icon, label, value, hint, primary, className }: KpiCardProps) {
  return (
    <Card size="sm" className={className}>
      <CardContent>
        <div className="flex items-center gap-2">
          {primary ? (
            <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-accent-soft text-accent">
              <Icon aria-hidden="true" className="size-4" />
            </span>
          ) : (
            <Icon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          )}
          <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            {label}
          </span>
        </div>
        <div
          className={cn(
            'mt-2 flex min-h-6 flex-wrap items-center gap-2 font-mono leading-none tabular-nums',
            primary ? 'text-xl font-medium' : 'text-lg text-foreground/80',
          )}
        >
          {value}
        </div>
        <p className="mt-1 min-h-4 truncate text-xs text-muted-foreground">{hint ?? ''}</p>
      </CardContent>
    </Card>
  )
}

function ValueSkeleton({ className }: { className?: string }) {
  return <Skeleton className={className ?? 'h-6 w-20'} />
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
            <Button variant="outline" size="xs" onClick={() => void refetch()}>
              Retry
            </Button>
          </AlertAction>
        </Alert>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <KpiCard
          primary
          className="sm:col-span-3 lg:col-span-2"
          icon={GaugeIcon}
          label="Bot status"
          value={
            isPending ? (
              <ValueSkeleton />
            ) : (
              <>
                <span>
                  {latency && latency.latency >= 0 ? formatNumber(latency.latency) : '—'}
                  <span className="ml-1 text-xs text-muted-foreground">ms</span>
                </span>
                <StatusBadge status={latency?.status} />
              </>
            )
          }
          hint={latency?.customStatus || 'Presence of the active account'}
        />
        <KpiCard
          icon={ClockIcon}
          label="Uptime"
          value={isPending ? <ValueSkeleton /> : formatUptime(latency?.uptime)}
          hint="Current gateway session"
        />
        <KpiCard
          icon={ServerIcon}
          label="Servers"
          value={
            isPending ? (
              <ValueSkeleton />
            ) : (
              formatNumber(latency?.guilds ?? sessionData?.guildCount)
            )
          }
          hint="Guilds cached"
        />
        <KpiCard
          icon={TerminalIcon}
          label="Commands"
          value={
            isPending ? (
              <ValueSkeleton />
            ) : (
              formatNumber(latency?.commands ?? sessionData?.commandCount)
            )
          }
          hint="Registered commands"
        />
      </div>
    </section>
  )
}
