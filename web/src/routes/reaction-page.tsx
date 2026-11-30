import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { TriangleAlertIcon } from 'lucide-react'
import { toast } from '@heroui/react'

import {
  reactionQueryKey,
  fetchReaction,
  getErrorMessage,
  saveReaction,
  type ReactionConfig,
} from '@/api/commands'
import { useSession } from '@/api/session'
import { PageHeader } from '@/components/commands/page-header'
import { ErrorState, TableSkeleton } from '@/components/commands/list-states'
import { ReactionScopeCard } from '@/components/commands/reaction-scope-card'
import { ReactionTriggersCard } from '@/components/commands/reaction-triggers-card'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { useSerializedSave } from '@/hooks/use-serialized-save'

/**
 * Autoreaction manager. Edits are applied to a local draft and persisted by
 * POSTing the whole config (the backend saves the request body verbatim).
 */
export function ReactionPage() {
  const queryClient = useQueryClient()
  const { data: session } = useSession()
  const activeAccount = session?.status === 'authenticated' ? session.data.activeAccount : null
  const activeAccountRef = useRef(activeAccount)
  useEffect(() => {
    activeAccountRef.current = activeAccount
  }, [activeAccount])

  const query = useQuery({ queryKey: reactionQueryKey(activeAccount), queryFn: fetchReaction })

  // Serialized: rapid toggles queue instead of racing, and one toast covers
  // the whole batch.
  const saver = useSerializedSave({
    save: (config: ReactionConfig) => saveReaction(config),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: reactionQueryKey(activeAccountRef.current) })
      toast.success('Reaction settings saved')
    },
    onError: (error) => {
      toast.danger(getErrorMessage(error, 'Could not save reaction settings.'))
      void queryClient.invalidateQueries({ queryKey: reactionQueryKey(activeAccountRef.current) })
    },
  })

  const [draft, setDraft] = useState<ReactionConfig | null>(null)
  const [userNames, setUserNames] = useState<Record<string, string>>({})
  const [confirmGlobalOpen, setConfirmGlobalOpen] = useState(false)

  const prevAccountRef = useRef(activeAccount)
  useEffect(() => {
    if (prevAccountRef.current !== activeAccount) {
      prevAccountRef.current = activeAccount
      setDraft(null)
    }
  }, [activeAccount])

  // Re-sync the draft whenever fresh server data arrives.
  useEffect(() => {
    if (query.data) setDraft(query.data)
  }, [query.data])

  if (!draft) {
    if (query.isError) {
      return (
        <div className="space-y-4">
          <PageHeader
            title="Auto Reaction"
            description="Automatically react to messages using configurable rules."
          />
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        </div>
      )
    }
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading auto reaction settings">
        <PageHeader title="Auto Reaction" />
        {[0, 1].map((index) => (
          <Card key={index}>
            <CardContent className="space-y-3">
              <Skeleton className="h-5 w-32" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </CardContent>
          </Card>
        ))}
        <TableSkeleton rows={2} label="Loading triggers" />
      </div>
    )
  }

  const commit = (next: ReactionConfig) => {
    setDraft(next)
    saver.save(next)
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Auto Reaction"
        description="Automatically react to messages using configurable rules."
        actions={
          <div className="flex items-center gap-2.5 rounded-lg border p-2">
            <Switch
              id="reaction-global"
              checked={draft.global}
              disabled={saver.isSaving}
              onCheckedChange={(checked) => {
                // Enabling reacts in every server; confirm first. Disabling
                // is always safe and applies immediately.
                if (checked) setConfirmGlobalOpen(true)
                else commit({ ...draft, global: false })
              }}
            />
            <label htmlFor="reaction-global" className="cursor-pointer text-sm font-medium">
              Enable everywhere
            </label>
          </div>
        }
      />

      <AlertDialog open={confirmGlobalOpen} onOpenChange={setConfirmGlobalOpen}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogMedia>
              <TriangleAlertIcon aria-hidden="true" />
            </AlertDialogMedia>
            <AlertDialogTitle>Enable reactions everywhere?</AlertDialogTitle>
            <AlertDialogDescription>
              The bot will react in every server and channel, ignoring
              whitelists. This is a high spam risk and can get the account
              flagged.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => commit({ ...draft, global: true })}
            >
              Enable everywhere
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <ReactionScopeCard config={draft} saving={saver.isSaving} onChange={commit} />

      <div className="grid grid-cols-1 gap-3 xl:grid-cols-2">
        <ReactionTriggersCard
          variant="text"
          entries={Object.entries(draft.textTriggers)}
          userNames={userNames}
          saving={saver.isSaving}
          onAdd={(trigger, emojis) =>
            commit({ ...draft, textTriggers: { ...draft.textTriggers, [trigger]: emojis } })
          }
          onEdit={(previousTrigger, nextTrigger, emojis) => {
            const next = { ...draft.textTriggers }
            if (previousTrigger !== nextTrigger) delete next[previousTrigger]
            next[nextTrigger] = emojis
            commit({ ...draft, textTriggers: next })
          }}
          onRemove={(trigger) => {
            const next = { ...draft.textTriggers }
            delete next[trigger]
            commit({ ...draft, textTriggers: next })
          }}
        />
        <ReactionTriggersCard
          variant="user"
          entries={Object.entries(draft.userTriggers)}
          userNames={userNames}
          saving={saver.isSaving}
          onAdd={(userId, emojis, label) => {
            if (label) setUserNames((current) => ({ ...current, [userId]: label }))
            commit({ ...draft, userTriggers: { ...draft.userTriggers, [userId]: emojis } })
          }}
          onEdit={(previousId, nextId, emojis, label) => {
            if (label) setUserNames((current) => ({ ...current, [nextId]: label }))
            const next = { ...draft.userTriggers }
            if (previousId !== nextId) delete next[previousId]
            next[nextId] = emojis
            commit({ ...draft, userTriggers: next })
          }}
          onRemove={(userId) => {
            const next = { ...draft.userTriggers }
            delete next[userId]
            commit({ ...draft, userTriggers: next })
          }}
        />
      </div>
    </div>
  )
}
