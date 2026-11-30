import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from '@heroui/react'

import { getErrorMessage } from '@/api/commands'
import {
  timedMsgQueryKey,
  fetchTimedMsgJobs,
  removeTimedMsgJob,
  type TimedMsgJob,
} from '@/api/schedulers'
import { useSession } from '@/api/session'
import { PageHeader } from '@/components/commands/page-header'
import { ListStates } from '@/components/commands/list-states'
import { TimedMsgForm } from '@/components/schedulers/timed-msg-form'
import { TimedMsgTable } from '@/components/schedulers/timed-msg-table'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'

/**
 * One-off scheduled messages. GET /api/timed-msg lists pending jobs;
 * POST takes `{ action: 'add', channelId, message, timestamp, timezone }` or
 * `{ action: 'remove', id }`.
 */
export function TimedMsgPage() {
  const queryClient = useQueryClient()
  const { data: session } = useSession()
  const activeAccount = session?.status === 'authenticated' ? session.data.activeAccount : null
  const [editingJob, setEditingJob] = useState<TimedMsgJob | null>(null)

  const prevAccountRef = useRef(activeAccount)
  useEffect(() => {
    if (prevAccountRef.current !== activeAccount) {
      prevAccountRef.current = activeAccount
      setEditingJob(null)
    }
  }, [activeAccount])

  const query = useQuery({
    queryKey: timedMsgQueryKey(activeAccount),
    queryFn: fetchTimedMsgJobs,
    // Sent jobs must disappear and countdowns must stay accurate.
    refetchInterval: 30_000,
  })

  const jobs = [...(query.data ?? [])].sort(
    (a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime(),
  )

  const removeMutation = useMutation({
    mutationFn: removeTimedMsgJob,
    onSuccess: async (_data, deletedId) => {
      if (editingJob?.id === deletedId) setEditingJob(null)
      await queryClient.invalidateQueries({ queryKey: timedMsgQueryKey(activeAccount) })
      toast.success('Scheduled message cancelled')
    },
    onError: (error) =>
      toast.danger(getErrorMessage(error, 'Could not cancel the scheduled message.')),
  })

  return (
    <div className="space-y-4">
      <PageHeader
        title="Timed Messages"
        description="Send a one-off message to a channel or user at an exact future time."
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-5 lg:sticky top-16 lg:self-start">
          <CardHeader>
            <CardTitle>{editingJob ? 'Edit scheduled message' : 'Schedule a message'}</CardTitle>
            <CardDescription>
              {editingJob
                ? 'Update the target, scheduled time, or message content.'
                : 'The target ID is verified and the time is stored in UTC for the picked timezone.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <TimedMsgForm
              key={activeAccount ?? 'none'}
              editingJob={editingJob}
              onCancelEdit={() => setEditingJob(null)}
            />
          </CardContent>
        </Card>

        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>Upcoming messages</CardTitle>
            <CardDescription>
              {jobs.length > 0
                ? `${jobs.length} message${jobs.length === 1 ? '' : 's'} waiting to be sent.`
                : 'Nothing scheduled yet.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ListStates
              isLoading={query.isPending}
              error={query.isError ? query.error : undefined}
              onRetry={() => void query.refetch()}
              isEmpty={jobs.length === 0}
              emptyTitle="No scheduled messages"
              emptyDescription="Schedule a message to get started — it will fire at the chosen time."
            >
              <TimedMsgTable
                jobs={jobs}
                pending={removeMutation.isPending}
                editingJobId={editingJob?.id ?? null}
                onEdit={setEditingJob}
                onDelete={(id) => removeMutation.mutate(id)}
              />
            </ListStates>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
