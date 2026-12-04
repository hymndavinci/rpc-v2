import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { InboxIcon, RotateCwIcon, SquareIcon, Trash2Icon } from 'lucide-react'
import { Table, toast } from '@heroui/react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { JobConfirmDialog, type PendingJobAction } from './job-confirm-dialog'
import { JobStatusBadge } from './job-status-badge'
import { cancelWorkerJob, deleteWorkerJob, type WorkerJob, type WorkerJobFilters } from '@/api/worker'
import { formatDateTime } from '@/lib/format'
import { friendlyErrorMessage } from '@/lib/errors'

interface JobsTableProps {
  jobs: WorkerJob[]
  filters: WorkerJobFilters
  isPending: boolean
  isError: boolean
  error: unknown
  workerUnavailable?: boolean
  onRetry: () => void
  onViewJob: (jobId: string) => void
  onResetFilters?: () => void
}

export function JobsTable({
  jobs,
  filters,
  isPending,
  isError,
  error,
  workerUnavailable = false,
  onRetry,
  onViewJob,
  onResetFilters,
}: JobsTableProps) {
  const queryClient = useQueryClient()
  const [pending, setPending] = useState<PendingJobAction | null>(null)

  const busy = useMutation({
    mutationFn: (action: PendingJobAction) =>
      action.kind === 'cancel' ? cancelWorkerJob(action.jobId) : deleteWorkerJob(action.jobId),
    onSuccess: (_data, action) => {
      toast.success(`${action.kind === 'delete' ? 'Deleted' : 'Cancelled'} job ${action.jobId}`)
      queryClient.invalidateQueries({ queryKey: ['worker', 'jobs'] })
      setPending(null)
    },
    onError: (err: Error) => toast.danger(friendlyErrorMessage(err, 'Could not update the job.')),
  })

  if (isPending) {
    return (
      <div className="space-y-2 p-3" aria-busy="true" aria-label="Loading jobs">
        {Array.from({ length: 5 }, (_, index) => (
          <Skeleton key={index} className="h-8 w-full" />
        ))}
      </div>
    )
  }

  if (workerUnavailable) {
    return (
      <div role="status" className="flex flex-col items-center px-4 py-8 text-center">
        <div
          aria-hidden="true"
          className="mb-3 flex size-10 items-center justify-center rounded-[3px] bg-secondary text-muted-foreground"
        >
          <InboxIcon className="size-4" />
        </div>
        <h3 className="text-sm font-semibold text-foreground">Jobs unavailable</h3>
        <p className="mt-1 max-w-xs text-sm text-muted-foreground">
          Connect a healthy worker server above to view and manage background jobs.
        </p>
      </div>
    )
  }

  if (isError) {
    return (
      <div className="p-3">
        <Alert variant="destructive">
          <AlertTitle>Failed to load jobs</AlertTitle>
          <AlertDescription>{friendlyErrorMessage(error, 'Could not load jobs.')}</AlertDescription>
        </Alert>
        <Button variant="outline" size="sm" className="mt-3" onClick={onRetry}>
          <RotateCwIcon aria-hidden="true" data-icon="inline-start" />
          Retry
        </Button>
      </div>
    )
  }

  const hasFilters = filters.status !== '' || filters.type !== ''

  if (jobs.length === 0) {
    return (
      <div role="status" className="flex flex-col items-center px-4 py-8 text-center">
        <div
          aria-hidden="true"
          className="mb-3 flex size-10 items-center justify-center rounded-[3px] bg-secondary text-muted-foreground"
        >
          <InboxIcon className="size-4" />
        </div>
        <h3 className="text-sm font-semibold text-foreground">No jobs found</h3>
        <p className="mt-1 max-w-xs text-sm text-muted-foreground">
          {hasFilters
            ? 'Nothing matches the current status/type filters.'
            : 'Submitted jobs will show up here.'}
        </p>
        {hasFilters && onResetFilters && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="mt-3"
            onClick={onResetFilters}
          >
            Reset filters
          </Button>
        )}
      </div>
    )
  }

  return (
    <>
      <Table variant="secondary">
        <Table.ScrollContainer>
          <Table.Content aria-label="Worker jobs" selectionMode="none">
            <Table.Header>
              <Table.Column isRowHeader>ID</Table.Column>
              <Table.Column className="hidden sm:table-cell">Type</Table.Column>
              <Table.Column>Status</Table.Column>
              <Table.Column className="hidden sm:table-cell">Created</Table.Column>
              <Table.Column className="w-24">
                <span className="sr-only">Actions</span>
              </Table.Column>
            </Table.Header>
            <Table.Body>
              {jobs.map((job) => {
                const canCancel = job.status === 'queued' || job.status === 'processing'
                const canDelete = job.status !== 'processing'
                return (
                  <Table.Row
                    key={job.id}
                    id={job.id}
                    className="cursor-pointer"
                    onClick={(event) => {
                      if ((event.target as HTMLElement).closest('button')) return
                      onViewJob(job.id)
                    }}
                  >
                    <Table.Cell>
                      <Button
                        variant="ghost"
                        size="xs"
                        className="max-w-[140px] font-mono text-xs sm:max-w-[160px]"
                        aria-label={`View details for job ${job.id}`}
                        onClick={(event) => {
                          event.stopPropagation()
                          onViewJob(job.id)
                        }}
                      >
                        <span className="truncate">{job.id}</span>
                      </Button>
                    </Table.Cell>
                    <Table.Cell className="hidden capitalize sm:table-cell">{job.type}</Table.Cell>
                    <Table.Cell>
                      <JobStatusBadge status={job.status} />
                    </Table.Cell>
                    <Table.Cell className="hidden whitespace-nowrap text-muted-foreground sm:table-cell">
                      {formatDateTime(job.createdAt)}
                    </Table.Cell>
                    <Table.Cell>
                      <div className="flex justify-end gap-1">
                        {canCancel && (
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="text-muted-foreground hover:text-destructive"
                            aria-label={`Cancel job ${job.id}`}
                            onClick={(event) => {
                              event.stopPropagation()
                              setPending({ kind: 'cancel', jobId: job.id })
                            }}
                          >
                            <SquareIcon aria-hidden="true" />
                          </Button>
                        )}
                        {canDelete && (
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            aria-label={`Delete job ${job.id}`}
                            onClick={(event) => {
                              event.stopPropagation()
                              setPending({ kind: 'delete', jobId: job.id })
                            }}
                          >
                            <Trash2Icon aria-hidden="true" />
                          </Button>
                        )}
                      </div>
                    </Table.Cell>
                  </Table.Row>
                )
              })}
            </Table.Body>
          </Table.Content>
        </Table.ScrollContainer>
      </Table>

      <JobConfirmDialog
        action={pending}
        busy={busy.isPending}
        onConfirm={() => pending && busy.mutate(pending)}
        onOpenChange={(open) => !open && setPending(null)}
      />
    </>
  )
}
