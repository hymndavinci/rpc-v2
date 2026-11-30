import { useState } from 'react'
import { ActivityIcon, PlusIcon, TriangleAlertIcon } from 'lucide-react'
import { Chip, toast } from '@heroui/react'

import { useDeleteMonitor, usePingMonitor, useUptimeMonitors } from '@/api/home'
import type { UptimeMonitor } from '@/api/home'
import { ApiError } from '@/api/client'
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

import { AddMonitorDialog } from './add-monitor-dialog'
import { MonitorsTable } from './monitors-table'

function MonitorsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading uptime monitors" className="space-y-3">
      {Array.from({ length: 4 }).map((_, index) => (
        <Skeleton key={index} className="h-8 w-full" />
      ))}
    </div>
  )
}

export function UptimeMonitorsCard() {
  const { data, isPending, isError, error, refetch } = useUptimeMonitors()
  const deleteMonitor = useDeleteMonitor()
  const pingMonitor = usePingMonitor()
  const [dialogOpen, setDialogOpen] = useState(false)
  const [pingingId, setPingingId] = useState<string | null>(null)

  const monitors = Array.isArray(data) ? data : []
  const upCount = monitors.filter((monitor) => monitor.stats?.lastStatus === 'up').length
  const downCount = monitors.filter((monitor) => monitor.stats?.lastStatus === 'down').length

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
    <Card className="h-full gap-2 p-3">
      <CardHeader>
        <CardTitle>
          <h2>Uptime monitors</h2>
        </CardTitle>
        <CardDescription>Scheduled HTTP health checks.</CardDescription>
        <CardAction className="flex items-center gap-2">
          {!isPending && !isError && monitors.length > 0 && (
            <>
              <Chip color="success" variant="soft" size="sm">
                {upCount} up
              </Chip>
              {downCount > 0 && (
                <Chip color="danger" variant="soft" size="sm">
                  {downCount} down
                </Chip>
              )}
            </>
          )}
          <Button size="sm" onClick={() => setDialogOpen(true)}>
            <PlusIcon aria-hidden="true" data-icon="inline-start" />
            Add monitor
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent>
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
              <Button variant="outline" size="xs" onClick={() => void refetch()}>
                Retry
              </Button>
            </AlertAction>
          </Alert>
        ) : monitors.length === 0 ? (
          <div
            role="status"
            className="flex flex-col items-center justify-center gap-2 rounded-md border border-dashed py-6 text-center"
          >
            <ActivityIcon aria-hidden="true" className="size-6 text-muted-foreground" />
            <p className="text-sm font-medium">No monitors yet</p>
            <p className="max-w-64 text-xs text-muted-foreground">
              Add a URL to keep an eye on its availability.
            </p>
            <Button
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
            onPing={handlePing}
            onDelete={handleDelete}
          />
        )}
      </CardContent>

      <AddMonitorDialog open={dialogOpen} onOpenChange={setDialogOpen} />
    </Card>
  )
}
