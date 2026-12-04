import { LoaderCircleIcon, Trash2Icon, ZapIcon } from 'lucide-react'
import { Table } from '@heroui/react'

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
import { StatusPill, type StatusTone } from '@/components/ui/status-badge'

type MonitorStatus = UptimeMonitor['stats']['lastStatus']

const MONITOR_STATUS_META: Record<MonitorStatus, { label: string; tone: StatusTone }> = {
  up: { label: 'Up', tone: 'online' },
  down: { label: 'Down', tone: 'dnd' },
  unknown: { label: 'Unknown', tone: 'offline' },
}

/** Persisted monitors can carry unexpected status values; never let one crash the table. */
function resolveMonitorStatus(status: string | undefined): MonitorStatus {
  return status === 'up' || status === 'down' ? status : 'unknown'
}

interface MonitorsTableProps {
  monitors: UptimeMonitor[]
  pingingId: string | null
  pingingAll?: boolean
  onPing: (monitor: UptimeMonitor) => void
  onDelete: (monitor: UptimeMonitor) => void
}

export function MonitorsTable({
  monitors,
  pingingId,
  pingingAll = false,
  onPing,
  onDelete,
}: MonitorsTableProps) {
  return (
    <Table className="overflow-hidden rounded-[4px] border border-border bg-card shadow-none">
      <Table.ScrollContainer>
        <Table.Content aria-label="Uptime monitors" selectionMode="none">
          <Table.Header>
            <Table.Column
              isRowHeader
              className="border-b border-separator bg-secondary/50 font-sans text-xs font-semibold text-muted-foreground"
            >
              Name
            </Table.Column>
            <Table.Column className="hidden border-b border-separator bg-secondary/50 font-sans text-xs font-semibold text-muted-foreground md:table-cell">
              URL
            </Table.Column>
            <Table.Column className="hidden border-b border-separator bg-secondary/50 text-right font-sans text-xs font-semibold text-muted-foreground sm:table-cell">
              Interval
            </Table.Column>
            <Table.Column className="hidden border-b border-separator bg-secondary/50 text-right font-sans text-xs font-semibold text-muted-foreground sm:table-cell">
              Avg
            </Table.Column>
            <Table.Column className="border-b border-separator bg-secondary/50 font-sans text-xs font-semibold text-muted-foreground">
              Status
            </Table.Column>
            <Table.Column className="border-b border-separator bg-secondary/50">
              <span className="sr-only">Actions</span>
            </Table.Column>
          </Table.Header>
          <Table.Body items={monitors}>
            {(monitor) => {
              const statusMeta = MONITOR_STATUS_META[resolveMonitorStatus(monitor.stats?.lastStatus)]
              const isRowPinging = pingingAll || pingingId === monitor.id
              return (
                <Table.Row
                  id={monitor.id}
                  className="border-b border-separator transition-colors last:border-b-0 hover:bg-secondary/40"
                >
                  <Table.Cell className="max-w-28 font-sans text-sm font-medium text-foreground sm:max-w-52">
                    <span className="block truncate" title={monitor.name}>
                      {monitor.name}
                    </span>
                  </Table.Cell>
                  <Table.Cell className="hidden max-w-80 md:table-cell">
                    <span
                      className="block truncate font-mono text-xs text-muted-foreground"
                      title={monitor.url}
                    >
                      {monitor.url}
                    </span>
                  </Table.Cell>
                  <Table.Cell className="hidden text-right font-mono text-xs font-medium tabular-nums text-foreground sm:table-cell">
                    {monitor.interval}s
                  </Table.Cell>
                  <Table.Cell className="hidden text-right font-mono text-xs font-medium tabular-nums text-foreground sm:table-cell">
                    {monitor.stats?.avgMs != null ? `${monitor.stats.avgMs} ms` : '—'}
                  </Table.Cell>
                  <Table.Cell>
                    <StatusPill tone={statusMeta.tone} label={statusMeta.label} />
                  </Table.Cell>
                  <Table.Cell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Ping ${monitor.name}`}
                        disabled={pingingAll || pingingId !== null}
                        onClick={() => onPing(monitor)}
                      >
                        {isRowPinging ? (
                          <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
                        ) : (
                          <ZapIcon aria-hidden="true" />
                        )}
                      </Button>
                      <AlertDialog>
                        <AlertDialogTrigger asChild>
                          <Button
                            type="button"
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
                              variant="destructive"
                              onClick={() => onDelete(monitor)}
                            >
                              Delete
                            </AlertDialogAction>
                          </AlertDialogFooter>
                        </AlertDialogContent>
                      </AlertDialog>
                    </div>
                  </Table.Cell>
                </Table.Row>
              )
            }}
          </Table.Body>
        </Table.Content>
      </Table.ScrollContainer>
    </Table>
  )
}
