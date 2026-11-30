import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from '@heroui/react'

import {
  clearQuestLogs,
  questQueryKey,
  startAccountQuests,
  stopAccountQuests,
  useQuestStatus,
} from '@/api/quest'
import { getErrorMessage } from '@/api/commands'
import { useSession } from '@/api/session'
import { ErrorState, TableSkeleton } from '@/components/commands/list-states'
import { PageHeader } from '@/components/commands/page-header'
import { QuestControls } from '@/components/quest/quest-controls'
import { QuestLogPanel } from '@/components/quest/quest-log-panel'
import { QuestStatusCards } from '@/components/quest/quest-status-card'
import { useDocumentHidden } from '@/hooks/use-document-hidden'

/**
 * Quest manager for the active account. GET /api/quests is polled fast while
 * visible and slower while hidden; mutations invalidate that same query.
 */
export function QuestPage() {
  const queryClient = useQueryClient()
  const { data: session } = useSession()
  const activeAccount = session?.status === 'authenticated' ? session.data.activeAccount : null
  const hidden = useDocumentHidden()
  const query = useQuestStatus(hidden, activeAccount)

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: questQueryKey(activeAccount) })

  const startQuests = useMutation({
    mutationFn: startAccountQuests,
    onSuccess: async () => {
      await Promise.all([
        invalidate(),
        queryClient.invalidateQueries({ queryKey: ['live-summary'] }),
      ])
      toast.success('Quest run started')
    },
    onError: (error) => toast.danger(getErrorMessage(error, 'Could not start the quest run.')),
  })

  const stopQuests = useMutation({
    mutationFn: stopAccountQuests,
    onSuccess: async () => {
      await Promise.all([
        invalidate(),
        queryClient.invalidateQueries({ queryKey: ['live-summary'] }),
      ])
      toast.success('Quest run stopped')
    },
    onError: (error) => toast.danger(getErrorMessage(error, 'Could not stop the quest run.')),
  })

  const clearLogs = useMutation({
    mutationFn: clearQuestLogs,
    onSuccess: async () => {
      await invalidate()
      toast.success('Quest logs cleared')
    },
    onError: (error) => toast.danger(getErrorMessage(error, 'Could not clear the quest logs.')),
  })

  return (
    <div className="space-y-4">
      <PageHeader
        title="Quests"
        description="Run and track Discord promo quests for your active account."
        actions={
          <QuestControls
            onStart={() => startQuests.mutate()}
            onStop={() => stopQuests.mutate()}
            startPending={startQuests.isPending}
            stopPending={stopQuests.isPending}
            isRunning={query.data?.isRunning ?? false}
          />
        }
      />

      {query.isPending ? (
        <TableSkeleton rows={4} label="Loading quest status" />
      ) : query.isError ? (
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      ) : (
        <>
          <QuestStatusCards data={query.data} />

          <QuestLogPanel
            logs={query.data.logs}
            onClear={() => clearLogs.mutate()}
            clearPending={clearLogs.isPending}
          />
        </>
      )}
    </div>
  )
}
