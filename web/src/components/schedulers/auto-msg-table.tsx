import { Table } from '@heroui/react'
import { PencilIcon } from 'lucide-react'

import type { AutoMsgJob, IntervalUnit } from '@/api/schedulers'
import { ConfirmDeleteButton } from '@/components/commands/confirm-delete-button'
import { Button } from '@/components/ui/button'
import { ChannelTarget } from './channel-target'

const UNIT_LABEL: Record<IntervalUnit, string> = {
  second: 'second',
  minute: 'minute',
  hour: 'hour',
  day: 'day',
}

function formatInterval(job: AutoMsgJob): string {
  const plural = job.interval === 1 ? '' : 's'
  return `Every ${job.interval} ${UNIT_LABEL[job.unit]}${plural}`
}

interface AutoMsgTableProps {
  jobs: AutoMsgJob[]
  pending?: boolean
  editingChannelId?: string | null
  onEdit: (job: AutoMsgJob) => void
  onDelete: (channelId: string) => void
}

/** Active auto-message schedules, one row per target channel. */
export function AutoMsgTable({
  jobs,
  pending = false,
  editingChannelId = null,
  onEdit,
  onDelete,
}: AutoMsgTableProps) {
  return (
    <Table>
      <Table.ScrollContainer>
        <Table.Content aria-label="Active auto-message schedules" selectionMode="none">
          <Table.Header>
            <Table.Column isRowHeader>Channel</Table.Column>
            <Table.Column className="hidden md:table-cell">Message</Table.Column>
            <Table.Column className="hidden text-end sm:table-cell">Interval</Table.Column>
            <Table.Column className="w-20">
              <span className="sr-only">Actions</span>
            </Table.Column>
          </Table.Header>
          <Table.Body>
            {jobs.map((job) => (
              <Table.Row
                key={job.channelId}
                id={job.channelId}
                className={editingChannelId === job.channelId ? 'bg-primary/15' : undefined}
              >
                <Table.Cell className="max-w-32 sm:max-w-44">
                  <ChannelTarget
                    channelId={job.channelId}
                    channelName={job.channelName}
                    guildName={job.guildName}
                  />
                  <p className="mt-1 line-clamp-2 text-xs text-muted-foreground md:hidden">
                    {job.message}
                  </p>
                  <p className="mt-0.5 font-mono text-xs text-muted-foreground sm:hidden">
                    {formatInterval(job)}
                  </p>
                </Table.Cell>
                <Table.Cell className="hidden max-w-sm truncate text-muted-foreground md:table-cell">
                  {job.message}
                </Table.Cell>
                <Table.Cell className="hidden whitespace-nowrap text-right font-mono text-xs text-muted-foreground sm:table-cell">
                  {formatInterval(job)}
                </Table.Cell>
                <Table.Cell className="text-right">
                  <div className="flex items-center justify-end gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      disabled={pending}
                      aria-label={`Edit schedule for ${job.channelName ? `#${job.channelName}` : job.channelId}`}
                      onClick={() => onEdit(job)}
                    >
                      <PencilIcon aria-hidden="true" className="size-3.5" />
                    </Button>
                    <ConfirmDeleteButton
                      itemLabel={`the schedule for ${job.channelId}`}
                      description="The recurring messages for this channel will stop immediately."
                      pending={pending}
                      onConfirm={() => onDelete(job.channelId)}
                    />
                  </div>
                </Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table.Content>
      </Table.ScrollContainer>
    </Table>
  )
}
