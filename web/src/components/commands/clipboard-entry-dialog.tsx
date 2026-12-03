import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { LoaderCircleIcon } from 'lucide-react'
import { toast } from '@heroui/react'

import {
  CLIPBOARD_QUERY_KEY,
  addClipboardEntry,
  removeClipboardEntry,
  type ClipboardEntry,
} from '@/api/commands'
import { friendlyErrorMessage } from '@/lib/errors'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

interface ClipboardEntryDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** When set the dialog edits an existing mapping instead of adding one. */
  initial?: ClipboardEntry | null
}

/**
 * Add / edit form for trigger → response mappings. Editing with a changed
 * trigger key chains add + remove because the backend has no rename action.
 */
export function ClipboardEntryDialog({ open, onOpenChange, initial }: ClipboardEntryDialogProps) {
  const queryClient = useQueryClient()
  const [trigger, setTrigger] = useState('')
  const [response, setResponse] = useState('')
  const [errors, setErrors] = useState<{ trigger?: string; response?: string }>({})

  const isEditing = initial !== null && initial !== undefined
  const formSyncKey = open ? `${initial?.trigger ?? ''}::${initial?.response ?? ''}` : null
  const [prevSyncKey, setPrevSyncKey] = useState<string | null>(null)
  if (formSyncKey !== prevSyncKey) {
    setPrevSyncKey(formSyncKey)
    if (open) {
      setTrigger(initial?.trigger ?? '')
      setResponse(initial?.response ?? '')
      setErrors({})
    }
  }

  const invalidate = () => queryClient.invalidateQueries({ queryKey: CLIPBOARD_QUERY_KEY })

  const mutation = useMutation({
    mutationFn: async (values: { trigger: string; response: string }) => {
      await addClipboardEntry(values.trigger, values.response)
      if (isEditing && initial && initial.trigger !== values.trigger) {
        await removeClipboardEntry(initial.trigger)
      }
    },
    onSuccess: async () => {
      await invalidate()
      toast.success(isEditing ? 'Mapping updated' : 'Mapping added')
      onOpenChange(false)
    },
    onError: (error) => toast.danger(friendlyErrorMessage(error, 'Could not save the mapping.')),
  })

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmedTrigger = trigger.trim()
    const trimmedResponse = response.trim()
    const nextErrors: typeof errors = {}
    if (trimmedTrigger === '') nextErrors.trigger = 'Trigger is required.'
    if (trimmedResponse === '') nextErrors.response = 'Response is required.'
    setErrors(nextErrors)
    if (Object.keys(nextErrors).length > 0) return
    mutation.mutate({ trigger: trimmedTrigger, response: trimmedResponse })
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm">
        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <DialogHeader>
            <DialogTitle>{isEditing ? 'Edit mapping' : 'Add mapping'}</DialogTitle>
            <DialogDescription>
              When a message starts with the trigger, the bot replies with the response.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="clipboard-trigger">Trigger</Label>
            <Input
              id="clipboard-trigger"
              value={trigger}
              placeholder="e.g. !rules"
              autoComplete="off"
              disabled={mutation.isPending}
              aria-invalid={errors.trigger ? true : undefined}
              aria-describedby={errors.trigger ? 'clipboard-trigger-error' : undefined}
              onChange={(event) => setTrigger(event.target.value)}
            />
            {errors.trigger && (
              <p id="clipboard-trigger-error" className="text-xs text-destructive">
                {errors.trigger}
              </p>
            )}
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="clipboard-response">Response</Label>
            <Textarea
              id="clipboard-response"
              value={response}
              placeholder="Canned reply sent back to the user."
              rows={4}
              disabled={mutation.isPending}
              aria-invalid={errors.response ? true : undefined}
              aria-describedby={errors.response ? 'clipboard-response-error' : undefined}
              onChange={(event) => setResponse(event.target.value)}
            />
            {errors.response && (
              <p id="clipboard-response-error" className="text-xs text-destructive">
                {errors.response}
              </p>
            )}
          </div>
        </div>

        <DialogFooter>
          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending && <LoaderCircleIcon aria-hidden="true" className="animate-spin" />}
            {isEditing ? 'Save changes' : 'Add mapping'}
          </Button>
        </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
