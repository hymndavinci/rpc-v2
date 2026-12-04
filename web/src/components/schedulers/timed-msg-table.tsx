import { useEffect, useState } from 'react'
import { Table } from '@heroui/react'
import { PencilIcon } from 'lucide-react'

import type { TimedMsgJob } from '@/api/schedulers'
import { formatDateTime } from '@/lib/format'
import { ConfirmDeleteButton } from '@/components/commands/confirm-delete-button'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ChannelTarget } from './channel-target'

function formatCountdown(targetMs: number, nowMs: number): string {
  const diff = targetMs - nowMs
  if (diff <= 0) return 'due'
  const days = Math.floor(diff / 86_400_000)
  const hours = Math.floor((diff % 86_400_000) / 3_600_000)
  const minutes = Math.floor((diff % 3_600_000) / 60_000)
  if (days > 0) return `in ${days}d ${hours}h`
  if (hours > 0) return `in ${hours}h ${minutes}m`
  return `in ${minutes}m`
}

interface TimedMsgTableProps {
  jobs: TimedMsgJob[]
  pending?: boolean
  editingJobId?: string | null
  onEdit: (job: TimedMsgJob) => void
  onDelete: (id: string) => void
}

/** Upcoming one-off messages sorted by send time. */
export function TimedMsgTable({
  jobs,
  pending = false,
  editingJobId = null,
  onEdit,
  onDelete,
}: TimedMsgTableProps) {
  // Ticking clock so countdowns advance instead of freezing at the mount time.
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000)
    return () => window.clearInterval(timer)
  }, [])

  return (
    <Table>
      <Table.ScrollContainer>
        <Table.Content aria-label="Upcoming timed messages" selectionMode="none">
          <Table.Header>
            <Table.Column isRowHeader>Target</Table.Column>
            <Table.Column className="hidden md:table-cell">Message</Table.Column>
            <Table.Column>Scheduled</Table.Column>
            <Table.Column className="hidden lg:table-cell">Timezone</Table.Column>
            <Table.Column className="w-20">
              <span className="sr-only">Actions</span>
            </Table.Column>
          </Table.Header>
          <Table.Body>
            {jobs.map((job) => {
              const targetMs = new Date(job.timestamp).getTime()
              const due = Number.isNaN(targetMs) || targetMs <= nowMs
              return (
                <Table.Row
                  key={job.id}
                  id={job.id}
                  className={editingJobId === job.id ? 'bg-primary/15' : undefined}
                >
                  <Table.Cell className="max-w-32 sm:max-w-40">
                    <ChannelTarget
                      channelId={job.channelId}
                      channelName={job.channelName}
                      guildName={job.guildName}
                    />
                    <p className="mt-1 line-clamp-2 text-xs text-muted-foreground md:hidden">
                      {job.message}
                    </p>
                  </Table.Cell>
                  <Table.Cell className="hidden max-w-sm truncate text-muted-foreground md:table-cell">
                    {job.message}
                  </Table.Cell>
                  <Table.Cell className="sm:whitespace-nowrap">
                    <span className="flex flex-col items-start gap-1 sm:flex-row sm:items-center sm:gap-2">
                      <span>{formatDateTime(job.timestamp)}</span>
                      <Badge
                        variant={due ? 'destructive' : 'secondary'}
                        className="font-mono text-xs tabular-nums"
                      >
                        {Number.isNaN(targetMs) ? 'invalid' : formatCountdown(targetMs, nowMs)}
                      </Badge>
                    </span>
                  </Table.Cell>
                  <Table.Cell className="hidden font-mono text-xs text-muted-foreground lg:table-cell">
                    {job.timezone ?? '—'}
                  </Table.Cell>
                  <Table.Cell className="text-right">
                    <div className="flex items-center justify-end gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        disabled={pending}
                        aria-label={`Edit scheduled message for ${job.channelName ? `#${job.channelName}` : job.channelId}`}
                        onClick={() => onEdit(job)}
                      >
                        <PencilIcon aria-hidden="true" className="size-3.5" />
                      </Button>
                      <ConfirmDeleteButton
                        itemLabel="the scheduled message"
                        description="The message will no longer be sent."
                        pending={pending}
                        onConfirm={() => onDelete(job.id)}
                      />
                    </div>
                  </Table.Cell>
                </Table.Row>
              )
            })}
          </Table.Body>
        </Table.Content>
      </Table.ScrollContainer>
    </Table>
  )
}
