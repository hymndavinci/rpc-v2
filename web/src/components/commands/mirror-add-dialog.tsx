import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { LoaderCircleIcon, PlusIcon } from 'lucide-react'
import { toast } from '@heroui/react'

import {
  mirrorQueryKey,
  addMirrorRule,
  deleteMirrorRule,
  type EntityMatch,
  type MirrorRule,
} from '@/api/commands'
import { getErrorMessage } from '@/lib/errors'
import { useSession } from '@/api/session'
import { EntityField } from '@/components/commands/entity-validator'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

type MirrorMode = 'normal' | 'webhook'

const MODE_OPTIONS: Array<{ value: MirrorMode; label: string }> = [
  { value: 'normal', label: 'Normal' },
  { value: 'webhook', label: 'Webhook (clone)' },
]

interface MirrorAddDialogProps {
  disabled?: boolean
  /** Controlled mode for editing an existing rule. */
  open?: boolean
  onOpenChange?: (open: boolean) => void
  initialRule?: MirrorRule | null
  initialWasPaused?: boolean
  onEditComplete?: (oldSourceId: string) => void
}

/** Dialog that validates both channels then creates or updates `{sourceId, targetId, mode}`. */
export function MirrorAddDialog({
  disabled,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  initialRule = null,
  initialWasPaused = false,
  onEditComplete,
}: MirrorAddDialogProps) {
  const queryClient = useQueryClient()
  const { data: session } = useSession()
  const activeAccount = session?.status === 'authenticated' ? session.data.activeAccount : null
  const isControlled = controlledOpen !== undefined
  const isEditing = initialRule !== null

  const [internalOpen, setInternalOpen] = useState(false)
  const open = isControlled ? controlledOpen : internalOpen
  const setOpen = (next: boolean) => {
    if (isControlled) {
      controlledOnOpenChange?.(next)
    } else {
      setInternalOpen(next)
    }
  }

  const [formKey, setFormKey] = useState(0)
  const [mode, setMode] = useState<MirrorMode>('normal')
  const [source, setSource] = useState<EntityMatch | null>(null)
  const [target, setTarget] = useState<EntityMatch | null>(null)

  const [prevOpen, setPrevOpen] = useState(open)
  const [prevInitialRule, setPrevInitialRule] = useState(initialRule)
  if (open !== prevOpen || initialRule !== prevInitialRule) {
    setPrevOpen(open)
    setPrevInitialRule(initialRule)
    if (open) {
      setMode(initialRule?.mode === 'webhook' ? 'webhook' : 'normal')
      setSource(null)
      setTarget(null)
      setFormKey((current) => current + 1)
    }
  }

  const mutation = useMutation({
    mutationFn: async (input: { sourceId: string; targetId: string; mode: MirrorMode }) => {
      if (initialRule && !initialWasPaused) {
        if (input.sourceId !== initialRule.sourceId) {
          await addMirrorRule(input)
          await deleteMirrorRule(initialRule.sourceId)
          return
        }
        await deleteMirrorRule(initialRule.sourceId)
        try {
          await addMirrorRule(input)
        } catch (error) {
          try {
            await addMirrorRule({
              sourceId: initialRule.sourceId,
              targetId: initialRule.targetId,
              mode: initialRule.mode === 'webhook' ? 'webhook' : 'normal',
            })
          } catch {
            // Best-effort restore of the previous rule if re-adding fails.
          }
          throw error
        }
        return
      }
      await addMirrorRule(input)
    },
    onMutate: () => ({ targetAccount: activeAccount, oldSourceId: initialRule?.sourceId ?? null }),
    onSuccess: async (_data, _vars, context) => {
      const targetAccount = context?.targetAccount ?? activeAccount
      if (context?.oldSourceId) {
        onEditComplete?.(context.oldSourceId)
      }
      await queryClient.invalidateQueries({ queryKey: mirrorQueryKey(targetAccount) })
      toast.success(isEditing ? 'Mirror updated' : 'Mirror started')
      setOpen(false)
      setSource(null)
      setTarget(null)
      setFormKey((current) => current + 1)
    },
    onError: (error, _vars, context) => {
      const targetAccount = context?.targetAccount ?? activeAccount
      void queryClient.invalidateQueries({ queryKey: mirrorQueryKey(targetAccount) })
      toast.danger(
        getErrorMessage(error, isEditing ? 'Could not update the mirror.' : 'Could not start the mirror.'),
      )
    },
  })

  const sameChannel = source !== null && target !== null && source.id === target.id
  const canSubmit =
    source !== null && target !== null && !sameChannel && !mutation.isPending

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canSubmit || !source || !target) return
    mutation.mutate({ sourceId: source.id, targetId: target.id, mode })
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {!isControlled && (
        <DialogTrigger asChild>
          <Button type="button" size="sm" disabled={disabled}>
            <PlusIcon aria-hidden="true" />
            Add mirror
          </Button>
        </DialogTrigger>
      )}
      <DialogContent className="max-w-sm">
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{isEditing ? 'Edit mirror' : 'New mirror'}</DialogTitle>
            <DialogDescription>
              {isEditing
                ? 'Update the source channel, target channel, or delivery mode.'
                : 'Copy every message from a source channel into a target channel.'}
            </DialogDescription>
          </DialogHeader>

          <div key={formKey} className="space-y-4">
            <EntityField
              kind="mirror"
              mirrorRole="source"
              label="Source channel"
              placeholder="Channel ID"
              hint="Messages are read from here."
              initialValue={initialRule?.sourceId}
              disabled={mutation.isPending}
              onResolved={setSource}
            />
            <EntityField
              kind="mirror"
              mirrorRole="target"
              checkWebhook={mode === 'webhook'}
              label="Target channel"
              placeholder="Channel ID"
              hint={
                mode === 'webhook'
                  ? 'Requires MANAGE_WEBHOOKS for clone mode.'
                  : undefined
              }
              initialValue={initialRule?.targetId}
              disabled={mutation.isPending}
              onResolved={setTarget}
            />
            <div className="space-y-1.5">
              <Label htmlFor="mirror-mode">Mode</Label>
              <Select value={mode} onValueChange={(value) => setMode(value as MirrorMode)}>
                <SelectTrigger id="mirror-mode" className="w-full">
                  <SelectValue placeholder="Select a mode" />
                </SelectTrigger>
                <SelectContent>
                  {MODE_OPTIONS.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                Webhook mode mirrors with the original username and avatar.
              </p>
            </div>
          </div>

          {sameChannel && (
            <p role="alert" className="text-xs text-destructive">
              Source and target must be different channels.
            </p>
          )}

          <DialogFooter>
            <Button type="submit" disabled={!canSubmit}>
              {mutation.isPending && <LoaderCircleIcon aria-hidden="true" className="animate-spin" />}
              {isEditing ? 'Save changes' : 'Start mirror'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
