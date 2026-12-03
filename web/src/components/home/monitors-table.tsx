import { LoaderCircleIcon, Trash2Icon, ZapIcon } from 'lucide-react'
import { Chip, Table } from '@heroui/react'

import type { UptimeMonitor } from '@/api/home'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

type MonitorStatus = UptimeMonitor['stats']['lastStatus']

const MONITOR_STATUS_META: Record<
  MonitorStatus,
  { label: string; chipColor: 'success' | 'danger' | 'default'; dotClassName: string }
> = {
  up: { label: 'Up', chipColor: 'success', dotClassName: 'bg-success' },
  down: {
    label: 'Down',
    chipColor: 'danger',
    dotClassName: 'bg-danger',
  },
  unknown: {
    label: 'Unknown',
    chipColor: 'default',
    dotClassName: 'bg-muted-foreground',
  },
}

/** Persisted monitors can carry unexpected status values; never let one crash the table. */
function resolveMonitorStatus(status: string | undefined): MonitorStatus {
  return status === 'up' || status === 'down' ? status : 'unknown'
}

function MonitorStatusBadge({ status }: { status: MonitorStatus }) {
  const meta = MONITOR_STATUS_META[resolveMonitorStatus(status)]
  return (
    <Chip color={meta.chipColor} variant="soft" size="sm" className="gap-1">
      <span aria-hidden="true" className={cn('size-2 rounded-full', meta.dotClassName)} />
      {meta.label}
    </Chip>
  )
}

interface MonitorsTableProps {
  monitors: UptimeMonitor[]
  pingingId: string | null
  onPing: (monitor: UptimeMonitor) => void
  onDelete: (monitor: UptimeMonitor) => void
}

export function MonitorsTable({
  monitors,
  pingingId,
  onPing,
  onDelete,
}: MonitorsTableProps) {
  return (
    <Table>
      <Table.ScrollContainer>
        <Table.Content aria-label="Uptime monitors" selectionMode="none">
          <Table.Header>
            <Table.Column isRowHeader>Name</Table.Column>
            <Table.Column className="hidden md:table-cell">URL</Table.Column>
            <Table.Column className="hidden text-right sm:table-cell">Interval</Table.Column>
            <Table.Column className="hidden text-right sm:table-cell">Avg</Table.Column>
            <Table.Column>Status</Table.Column>
            <Table.Column>
              <span className="sr-only">Actions</span>
            </Table.Column>
          </Table.Header>
          <Table.Body items={monitors}>
            {(monitor) => (
              <Table.Row id={monitor.id}>
                <Table.Cell className="max-w-40 truncate font-medium">
                  {monitor.name}
                </Table.Cell>
                <Table.Cell className="hidden max-w-48 md:table-cell">
                  <span
                    className="block truncate font-mono text-xs text-muted-foreground"
                    title={monitor.url}
                  >
                    {monitor.url}
                  </span>
                </Table.Cell>
                <Table.Cell className="hidden text-right font-mono text-xs tabular-nums sm:table-cell">
                  {monitor.interval}s
                </Table.Cell>
                <Table.Cell className="hidden text-right font-mono text-xs tabular-nums sm:table-cell">
                  {monitor.stats?.avgMs != null ? `${monitor.stats.avgMs} ms` : '—'}
                </Table.Cell>
                <Table.Cell>
                  <MonitorStatusBadge status={monitor.stats?.lastStatus} />
                </Table.Cell>
                <Table.Cell className="text-right">
                  <div className="flex justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Ping ${monitor.name}`}
                      disabled={pingingId === monitor.id}
                      onClick={() => onPing(monitor)}
                    >
                      {pingingId === monitor.id ? (
                        <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
                      ) : (
                        <ZapIcon aria-hidden="true" />
                      )}
                    </Button>
                    <AlertDialog>
                      <AlertDialogTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon-sm"
                          className="text-destructive hover:text-destructive"
                          aria-label={`Delete ${monitor.name}`}
                        >
                          <Trash2Icon aria-hidden="true" />
                        </Button>
                      </AlertDialogTrigger>
                      <AlertDialogContent>
                        <AlertDialogHeader>
                          <AlertDialogTitle>Delete “{monitor.name}”?</AlertDialogTitle>
                          <AlertDialogDescription>
                            This stops scheduled checks and removes its history. The action
                            cannot be undone.
                          </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                          <AlertDialogAction
                            onClick={() => onDelete(monitor)}
                            className="bg-destructive text-white hover:bg-destructive/90"
                          >
                            Delete
                          </AlertDialogAction>
                        </AlertDialogFooter>
                      </AlertDialogContent>
                    </AlertDialog>
                  </div>
                </Table.Cell>
              </Table.Row>
            )}
          </Table.Body>
        </Table.Content>
      </Table.ScrollContainer>
    </Table>
  )
}
