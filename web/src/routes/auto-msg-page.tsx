import { useEffect, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { TriangleAlertIcon } from 'lucide-react'
import { toast } from '@heroui/react'

import { getErrorMessage } from '@/api/commands'
import {
  autoMsgQueryKey,
  fetchAutoMsgJobs,
  removeAutoMsgJob,
  type AutoMsgJob,
} from '@/api/schedulers'
import { useSession } from '@/api/session'
import { PageHeader } from '@/components/commands/page-header'
import { ListStates } from '@/components/commands/list-states'
import { AutoMsgForm } from '@/components/schedulers/auto-msg-form'
import { AutoMsgTable } from '@/components/schedulers/auto-msg-table'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'

/**
 * Recurring messages manager. GET /api/auto-msg lists the saved jobs;
 * POST takes `{ action: 'add' | 'remove', channelId, message, interval, unit }`.
 */
export function AutoMsgPage() {
  const queryClient = useQueryClient()
  const { data: session } = useSession()
  const activeAccount = session?.status === 'authenticated' ? session.data.activeAccount : null
  const [editingJob, setEditingJob] = useState<AutoMsgJob | null>(null)

  const prevAccountRef = useRef(activeAccount)
  useEffect(() => {
    if (prevAccountRef.current !== activeAccount) {
      prevAccountRef.current = activeAccount
      setEditingJob(null)
    }
  }, [activeAccount])

  const query = useQuery({
    queryKey: autoMsgQueryKey(activeAccount),
    queryFn: fetchAutoMsgJobs,
    // Schedules change server-side (fires, other clients); refresh regularly.
    refetchInterval: 30_000,
  })

  const jobs = query.data ?? []

  const removeMutation = useMutation({
    mutationFn: removeAutoMsgJob,
    onSuccess: async (_data, deletedChannelId) => {
      if (editingJob?.channelId === deletedChannelId) setEditingJob(null)
      await queryClient.invalidateQueries({ queryKey: autoMsgQueryKey(activeAccount) })
      toast.success('Schedule deleted')
    },
    onError: (error) => toast.danger(getErrorMessage(error, 'Could not delete the schedule.')),
  })

  return (
    <div className="space-y-4">
      <PageHeader
        title="Auto Message"
        description="Send a recurring message to any channel on a fixed interval."
      />

      <Alert role="note">
        <TriangleAlertIcon aria-hidden="true" />
        <AlertTitle>Use with care</AlertTitle>
        <AlertDescription>
          Repeated automated messaging can violate Discord&apos;s terms and get the account
          rate-limited or suspended.
        </AlertDescription>
      </Alert>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card className="lg:col-span-5 lg:sticky top-16 lg:self-start">
          <CardHeader>
            <CardTitle>{editingJob ? 'Edit schedule' : 'Schedule a message'}</CardTitle>
            <CardDescription>
              {editingJob
                ? 'Update the target channel, interval, or message content.'
                : 'The channel ID is verified before saving.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <AutoMsgForm
              key={activeAccount ?? 'none'}
              editingJob={editingJob}
              onCancelEdit={() => setEditingJob(null)}
            />
          </CardContent>
        </Card>

        <Card className="lg:col-span-7">
          <CardHeader>
            <CardTitle>Active schedules</CardTitle>
            <CardDescription>
              {jobs.length > 0
                ? `${jobs.length} schedule${jobs.length === 1 ? '' : 's'} running.`
                : 'Nothing is being sent on repeat yet.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ListStates
              isLoading={query.isPending}
              error={query.isError ? query.error : undefined}
              onRetry={() => void query.refetch()}
              isEmpty={jobs.length === 0}
              emptyTitle="No active schedules"
              emptyDescription="Add a schedule to get started with recurring messages."
            >
              <AutoMsgTable
                jobs={jobs}
                pending={removeMutation.isPending}
                editingChannelId={editingJob?.channelId ?? null}
                onEdit={setEditingJob}
                onDelete={(channelId) => removeMutation.mutate(channelId)}
              />
            </ListStates>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
