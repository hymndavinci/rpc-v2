import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { LoaderCircleIcon, XIcon } from 'lucide-react'
import { toast } from '@heroui/react'

import type { EntityMatch } from '@/api/commands'
import { getErrorMessage } from '@/lib/errors'
import {
  timedMsgQueryKey,
  addTimedMsgJob,
  removeTimedMsgJob,
  type TimedMsgJob,
} from '@/api/schedulers'
import { useSession } from '@/api/session'
import { EntityField } from '@/components/commands/entity-validator'
import { TimezoneSelect } from '@/components/schedulers/timezone-select'
import { getLocalTimeZone, zonedWallClockToIso } from '@/components/schedulers/timezones'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Textarea } from '@/components/ui/textarea'

const MAX_MESSAGE_LENGTH = 2000

function formatDateInZoneForInput(date: Date, timeZone: string): string {
  try {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    }).formatToParts(date)
    const values: Record<string, string> = {}
    for (const part of parts) {
      if (part.type !== 'literal') values[part.type] = part.value
    }
    const hour = values.hour === '24' ? '00' : (values.hour ?? '00')
    return `${values.year}-${values.month}-${values.day}T${hour}:${values.minute}`
  } catch {
    const pad = (value: number) => String(value).padStart(2, '0')
    return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`
  }
}

function tomorrowAtNineInZone(timeZone: string): string {
  const tomorrow = new Date(Date.now() + 86_400_000)
  const formatted = formatDateInZoneForInput(tomorrow, timeZone)
  const datePart = formatted.split('T')[0]
  return datePart ? `${datePart}T09:00` : formatted
}

interface TimedMsgFormProps {
  editingJob?: TimedMsgJob | null
  onCancelEdit?: () => void
}

/** Add/edit form for one-off timed messages (channel or DM target). */
export function TimedMsgForm({ editingJob = null, onCancelEdit }: TimedMsgFormProps) {
  const queryClient = useQueryClient()
  const { data: session } = useSession()
  const activeAccount = session?.status === 'authenticated' ? session.data.activeAccount : null
  const isEditing = editingJob !== null

  const [match, setMatch] = useState<EntityMatch | null>(null)
  const [clearSignal, setClearSignal] = useState(0)
  const [fieldKey, setFieldKey] = useState(0)
  const [sendAt, setSendAt] = useState('')
  const [timezone, setTimezone] = useState(getLocalTimeZone)
  const [message, setMessage] = useState('')
  const [submitted, setSubmitted] = useState(false)

  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 15_000)
    return () => window.clearInterval(timer)
  }, [])

  const [prevEditingJob, setPrevEditingJob] = useState(editingJob)
  if (editingJob !== prevEditingJob) {
    setPrevEditingJob(editingJob)
    if (editingJob) {
      const zone = editingJob.timezone || getLocalTimeZone()
      setTimezone(zone)
      const parsed = new Date(editingJob.timestamp)
      setSendAt(Number.isNaN(parsed.getTime()) ? '' : formatDateInZoneForInput(parsed, zone))
      setMessage(editingJob.message)
      setMatch(null)
      setSubmitted(false)
      setFieldKey((current) => current + 1)
    }
  }

  const selectedIso = sendAt !== '' ? zonedWallClockToIso(sendAt, timezone) : null
  const isPastTime = selectedIso !== null && new Date(selectedIso).getTime() <= nowMs
  const messageTooLong = message.length > MAX_MESSAGE_LENGTH
  const messageEmpty = message.trim() === ''
  const messageValid = !messageEmpty && !messageTooLong
  const canSubmit = match !== null && sendAt !== '' && !isPastTime && messageValid

  const resetForm = () => {
    setMatch(null)
    setClearSignal((current) => current + 1)
    setSendAt('')
    setMessage('')
    setSubmitted(false)
  }

  const mutation = useMutation({
    mutationFn: async () => {
      // The picked wall-clock time in the chosen zone becomes a UTC instant.
      const timestamp = zonedWallClockToIso(sendAt, timezone)
      if (timestamp === null) throw new Error('Invalid date and time.')
      await addTimedMsgJob({
        channelId: match?.id ?? '',
        message: message.trim(),
        timestamp,
        timezone,
      })
      if (editingJob) {
        await removeTimedMsgJob(editingJob.id)
      }
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: timedMsgQueryKey(activeAccount) })
      toast.success(isEditing ? 'Scheduled message updated' : 'Message scheduled')
      if (isEditing) {
        onCancelEdit?.()
      }
      resetForm()
    },
    onError: (error) =>
      toast.danger(
        getErrorMessage(
          error,
          isEditing ? 'Could not update the scheduled message.' : 'Could not schedule the message.',
        ),
      ),
  })

  const handleSubmit = () => {
    setSubmitted(true)
    if (!canSubmit) return
    const target = new Date(zonedWallClockToIso(sendAt, timezone) ?? 0)
    if (target.getTime() <= Date.now()) {
      toast.danger('Pick a time in the future.')
      return
    }
    mutation.mutate()
  }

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
        handleSubmit()
      }}
    >
      {isEditing && (
        <div className="flex items-center justify-between gap-2 rounded-md border border-accent/40 bg-accent-soft/30 px-2.5 py-1.5 text-xs">
          <span className="truncate">
            Editing message for{' '}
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
          kind="mixed"
          label="Channel or user ID"
          placeholder="e.g. 123456789012345678"
          hint="Accepts a server channel or a user ID for a DM."
          initialValue={editingJob?.channelId}
          disabled={mutation.isPending}
          clearSignal={clearSignal}
          onResolved={setMatch}
        />
      </section>

      <section aria-label="When" className="space-y-3">
        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">When</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="timed-msg-at" className="text-[13px]">Date and time</Label>
            <Input
              id="timed-msg-at"
              type="datetime-local"
              min={formatDateInZoneForInput(new Date(nowMs), timezone)}
              value={sendAt}
              disabled={mutation.isPending}
              aria-invalid={isPastTime}
              onChange={(event) => setSendAt(event.target.value)}
            />
          </div>
          <TimezoneSelect
            id="timed-msg-timezone"
            value={timezone}
            onChange={setTimezone}
            disabled={mutation.isPending}
          />
        </div>

        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Quick time presets">
          <span className="text-xs text-muted-foreground">Quick set:</span>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={mutation.isPending}
            onClick={() => setSendAt(formatDateInZoneForInput(new Date(Date.now() + 15 * 60_000), timezone))}
          >
            +15m
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={mutation.isPending}
            onClick={() => setSendAt(formatDateInZoneForInput(new Date(Date.now() + 60 * 60_000), timezone))}
          >
            +1h
          </Button>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={mutation.isPending}
            onClick={() => setSendAt(tomorrowAtNineInZone(timezone))}
          >
            Tomorrow 09:00
          </Button>
        </div>

        {isPastTime && (
          <p role="alert" className="text-xs text-warning">
            Chosen date and time is in the past — pick a future time.
          </p>
        )}
      </section>

      <section aria-label="Message" className="space-y-3">
        <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">Message</p>
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="timed-msg-message" className="text-[13px]">Message content</Label>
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
            id="timed-msg-message"
            rows={4}
            placeholder="What should be sent at the scheduled time?"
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
              Enter a message to send at the scheduled time.
            </p>
          )}
        </div>
      </section>

      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" disabled={!canSubmit || mutation.isPending}>
          {mutation.isPending && <LoaderCircleIcon aria-hidden="true" className="animate-spin" />}
          {isEditing ? 'Save changes' : 'Schedule message'}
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
