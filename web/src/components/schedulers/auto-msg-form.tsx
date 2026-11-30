import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { LoaderCircleIcon, XIcon } from 'lucide-react'
import { toast } from '@heroui/react'

import type { EntityMatch } from '@/api/commands'
import { getErrorMessage } from '@/api/commands'
import {
  autoMsgQueryKey,
  addAutoMsgJob,
  removeAutoMsgJob,
  type AutoMsgJob,
  type IntervalUnit,
} from '@/api/schedulers'
import { useSession } from '@/api/session'
import { EntityField } from '@/components/commands/entity-validator'
import { IntervalFields } from '@/components/schedulers/interval-fields'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

const MIN_INTERVAL = 1
const MAX_MESSAGE_LENGTH = 2000

interface AutoMsgFormProps {
  editingJob?: AutoMsgJob | null
  onCancelEdit?: () => void
}

/** Add/edit form for recurring auto messages; the channel ID is validated first. */
export function AutoMsgForm({ editingJob = null, onCancelEdit }: AutoMsgFormProps) {
  const queryClient = useQueryClient()
  const { data: session } = useSession()
  const activeAccount = session?.status === 'authenticated' ? session.data.activeAccount : null
  const isEditing = editingJob !== null

  const [match, setMatch] = useState<EntityMatch | null>(null)
  const [clearSignal, setClearSignal] = useState(0)
  const [fieldKey, setFieldKey] = useState(0)
  const [interval, setInterval] = useState('10')
  const [unit, setUnit] = useState<IntervalUnit>('minute')
  const [message, setMessage] = useState('')
  const [submitted, setSubmitted] = useState(false)

  const [prevEditingJob, setPrevEditingJob] = useState(editingJob)
  if (editingJob !== prevEditingJob) {
    setPrevEditingJob(editingJob)
    if (editingJob) {
      setInterval(String(editingJob.interval))
      setUnit(editingJob.unit)
      setMessage(editingJob.message)
      setMatch(null)
      setSubmitted(false)
      setFieldKey((current) => current + 1)
    }
  }

  const intervalValue = Number(interval)
  const intervalValid = interval.trim() !== '' && Number.isInteger(intervalValue) && intervalValue >= MIN_INTERVAL
  const messageTooLong = message.length > MAX_MESSAGE_LENGTH
  const messageEmpty = message.trim() === ''
  const messageValid = !messageEmpty && !messageTooLong
  const canSubmit = match !== null && intervalValid && messageValid

  const resetForm = () => {
    setMatch(null)
    setClearSignal((current) => current + 1)
    setInterval('10')
    setUnit('minute')
    setMessage('')
    setSubmitted(false)
  }

  const mutation = useMutation({
    mutationFn: async () => {
      const targetChannelId = match?.id ?? ''
      await addAutoMsgJob({
        channelId: targetChannelId,
        message: message.trim(),
        interval: intervalValue,
        unit,
      })
      if (editingJob && editingJob.channelId !== targetChannelId) {
        await removeAutoMsgJob(editingJob.channelId)
      }
    },
    onMutate: () => ({ targetAccount: activeAccount }),
    onSuccess: async (_data, _vars, context) => {
      const targetAccount = context?.targetAccount ?? activeAccount
      await queryClient.invalidateQueries({ queryKey: autoMsgQueryKey(targetAccount) })
      toast.success(isEditing ? 'Schedule updated' : 'Schedule added')
      if (isEditing) {
        onCancelEdit?.()
      }
      resetForm()
    },
    onError: (error, _vars, context) => {
      const targetAccount = context?.targetAccount ?? activeAccount
      void queryClient.invalidateQueries({ queryKey: autoMsgQueryKey(targetAccount) })
      toast.danger(
        getErrorMessage(error, isEditing ? 'Could not update the schedule.' : 'Could not add the schedule.'),
      )
    },
  })

  const handleCancel = () => {
    onCancelEdit?.()
    resetForm()
  }

  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault()
        setSubmitted(true)
        if (canSubmit) mutation.mutate()
      }}
    >
      {isEditing && (
        <div className="flex items-center justify-between gap-2 rounded-md border border-accent/40 bg-accent-soft/30 px-2.5 py-1.5 text-xs">
          <span className="truncate">
            Editing schedule for{' '}
            <strong className="font-medium">
              {editingJob.channelName ? `#${editingJob.channelName}` : editingJob.channelId}
            </strong>
          </span>
          <Badge variant="secondary">Editing</Badge>
        </div>
      )}

      <section aria-label="Target" className="space-y-3">
        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Target</p>
        <EntityField
          key={fieldKey}
          kind="channel"
          label="Channel ID"
          placeholder="e.g. 123456789012345678"
          hint="Recurring messages are sent to this channel."
          initialValue={editingJob?.channelId}
          disabled={mutation.isPending}
          clearSignal={clearSignal}
          onResolved={setMatch}
        />
      </section>

      <section aria-label="Schedule" className="space-y-3">
        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Schedule</p>
        <IntervalFields
          value={interval}
          unit={unit}
          onValueChange={setInterval}
          onUnitChange={setUnit}
          disabled={mutation.isPending}
        />
        {(submitted || interval !== '') && !intervalValid && (
          <p role="alert" className="text-xs text-destructive">
            Interval must be a whole number of at least {MIN_INTERVAL}.
          </p>
        )}
      </section>

      <section aria-label="Message" className="space-y-3">
        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Message</p>
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="auto-msg-message" className="text-[13px]">Message content</Label>
            <span
              className={
                messageTooLong
                  ? 'font-mono text-xs text-destructive'
                  : 'font-mono text-xs text-muted-foreground'
              }
            >
              {message.length} / {MAX_MESSAGE_LENGTH}
            </span>
          </div>
          <Textarea
            id="auto-msg-message"
            rows={4}
            placeholder="What should be sent on every tick?"
            value={message}
            disabled={mutation.isPending}
            aria-invalid={messageTooLong || (submitted && messageEmpty)}
            onChange={(event) => setMessage(event.target.value)}
          />
          {messageTooLong && (
            <p role="alert" className="text-xs text-destructive">
              Discord messages cannot exceed {MAX_MESSAGE_LENGTH.toLocaleString()} characters.
            </p>
          )}
          {submitted && messageEmpty && (
            <p role="alert" className="text-xs text-destructive">
              Enter a message to send on each interval.
            </p>
          )}
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={!canSubmit || mutation.isPending}>
          {mutation.isPending && <LoaderCircleIcon aria-hidden="true" className="animate-spin" />}
          {isEditing ? 'Save changes' : 'Add schedule'}
        </Button>
        {isEditing && (
          <Button type="button" variant="outline" size="sm" disabled={mutation.isPending} onClick={handleCancel}>
            <XIcon aria-hidden="true" />
            Cancel
          </Button>
        )}
      </div>
    </form>
  )
}
