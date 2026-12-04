import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  ActivityIcon,
  LoaderCircleIcon,
  PlusIcon,
  TriangleAlertIcon,
  ZapIcon,
} from 'lucide-react'
import { toast } from '@heroui/react'

import {
  UPTIME_QUERY_KEY,
  useDeleteMonitor,
  usePingMonitor,
  useUptimeMonitors,
} from '@/api/home'
import type { UptimeCheck, UptimeMonitor } from '@/api/home'
import { ApiError, api } from '@/api/client'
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

import { AddMonitorDialog } from './add-monitor-dialog'
import { MonitorsTable } from './monitors-table'

function MonitorsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading uptime monitors" className="space-y-3">
      {Array.from({ length: 4 }).map((_, index) => (
        <Skeleton key={index} className="h-8 w-full rounded-[3px]" />
      ))}
    </div>
  )
}

export function UptimeMonitorsCard() {
  const queryClient = useQueryClient()
  const { data, isPending, isError, error, refetch } = useUptimeMonitors()
  const deleteMonitor = useDeleteMonitor()
  const pingMonitor = usePingMonitor()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [pingingId, setPingingId] = useState<string | null>(null)

  const monitors = Array.isArray(data) ? data : []
  const upCount = monitors.filter((monitor) => monitor.stats?.lastStatus === 'up').length
  const downCount = monitors.filter((monitor) => monitor.stats?.lastStatus === 'down').length

  const pingAllMonitors = useMutation({
    mutationFn: async (targets: UptimeMonitor[]) => {
      const results = await Promise.allSettled(
        targets.map((monitor) =>
          api.post<{ success: true; result: UptimeCheck }>(
            `/api/uptime/${encodeURIComponent(monitor.id)}/ping`,
          ),
        ),
      )

      let up = 0
      let down = 0
      let failed = 0
      for (const settled of results) {
        if (settled.status === 'fulfilled' && settled.value?.result) {
          if (settled.value.result.status === 'up') {
            up += 1
          } else {
            down += 1
          }
        } else {
          failed += 1
        }
      }
      return { total: targets.length, up, down, failed }
    },
    onSuccess: ({ total, up, down, failed }) => {
      void queryClient.invalidateQueries({ queryKey: UPTIME_QUERY_KEY })
      if (down === 0 && failed === 0) {
        toast.success(`Pinged ${total} ${total === 1 ? 'monitor' : 'monitors'}: all up`)
      } else {
        const parts: string[] = []
        if (up > 0) parts.push(`${up} up`)
        if (down > 0) parts.push(`${down} down`)
        if (failed > 0) parts.push(`${failed} failed`)
        toast.danger(`Pinged ${total} monitors: ${parts.join(', ')}`)
      }
    },
    onError: (cause) =>
      toast.danger(
        cause instanceof ApiError ? cause.message : 'Could not ping uptime monitors',
      ),
  })

  const handlePing = (monitor: UptimeMonitor) => {
    setPingingId(monitor.id)
    pingMonitor.mutate(monitor.id, {
      onSettled: () => setPingingId(null),
      onSuccess: (response) => {
        const check = response?.result
        if (!check) {
          toast.danger(`Could not ping ${monitor.name}`)
          return
        }
        if (check.status === 'up') {
          toast.success(`${monitor.name}: up (${check.ms} ms)`)
        } else {
          toast.danger(`${monitor.name}: down${check.error ? ` — ${check.error}` : ''}`)
        }
      },
      onError: (cause) =>
        toast.danger(
          cause instanceof ApiError
            ? cause.message
            : `Could not ping ${monitor.name}`,
        ),
    })
  }

  const handleDelete = (monitor: UptimeMonitor) => {
    deleteMonitor.mutate(monitor.id, {
      onSuccess: () => toast.success('Monitor removed'),
      onError: (cause) =>
        toast.danger(
          cause instanceof ApiError ? cause.message : 'Could not remove the monitor',
        ),
    })
  }

  return (
    <Card className="flex h-full flex-col gap-0 overflow-hidden p-0">
      <CardHeader className="border-b border-separator px-4 py-3">
        <CardTitle as="h2">Uptime monitors</CardTitle>
        <CardDescription>Scheduled HTTP health checks.</CardDescription>
        <CardAction className="flex flex-wrap items-center justify-start gap-2 sm:justify-end">
          {!isPending && !isError && monitors.length > 0 && (
            <>
              <StatusPill tone="online" label={`${upCount} up`} className="tabular-nums" />
              {downCount > 0 && (
                <StatusPill tone="dnd" label={`${downCount} down`} className="tabular-nums" />
              )}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={pingAllMonitors.isPending || pingingId !== null}
                onClick={() => pingAllMonitors.mutate(monitors)}
              >
                {pingAllMonitors.isPending ? (
                  <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
                ) : (
                  <ZapIcon aria-hidden="true" className="size-3.5" />
                )}
                {pingAllMonitors.isPending ? 'Pinging…' : 'Ping all'}
              </Button>
            </>
          )}
          <Button type="button" size="sm" onClick={() => setDialogOpen(true)}>
            <PlusIcon aria-hidden="true" data-icon="inline-start" />
            Add monitor
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex-1 p-4">
        {isPending ? (
          <MonitorsSkeleton />
        ) : isError ? (
          <Alert variant="destructive">
            <TriangleAlertIcon aria-hidden="true" />
            <AlertTitle>Monitors unavailable</AlertTitle>
            <AlertDescription>
              {friendlyErrorMessage(error, 'Could not load uptime monitors.')}
            </AlertDescription>
            <AlertAction>
              <Button variant="outline" size="sm" onClick={() => void refetch()}>
                Retry
              </Button>
            </AlertAction>
          </Alert>
        ) : monitors.length === 0 ? (
          <div
            role="status"
            className="flex flex-col items-center justify-center gap-2 rounded-[3px] border border-dashed border-border bg-secondary/30 py-8 text-center"
          >
            <ActivityIcon aria-hidden="true" className="size-6 text-muted-foreground" />
            <p className="text-sm font-semibold text-foreground">No monitors yet</p>
            <p className="max-w-64 text-xs text-muted-foreground">
              Add a URL to keep an eye on its availability.
            </p>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="mt-2"
              onClick={() => setDialogOpen(true)}
            >
              <PlusIcon aria-hidden="true" data-icon="inline-start" />
              Add monitor
            </Button>
          </div>
        ) : (
          <MonitorsTable
            monitors={monitors}
            pingingId={pingingId}
            pingingAll={pingAllMonitors.isPending}
            onPing={handlePing}
            onDelete={handleDelete}
          />
        )}
      </CardContent>

      <AddMonitorDialog open={dialogOpen} onOpenChange={setDialogOpen} />
    </Card>
  )
}
