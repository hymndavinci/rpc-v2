import { useState, type FormEvent } from 'react'
import { GlassesIcon, LoaderCircleIcon, MonitorIcon, SmartphoneIcon } from 'lucide-react'
import { toast } from '@heroui/react'

import { useLatency, useUpdateStatus } from '@/api/home'
import type { PresenceDevice, PresenceStatus } from '@/api/home'
import { ApiError } from '@/api/client'
import { useSession } from '@/api/session'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useSaveShortcut } from '@/hooks/use-save-shortcut'
import { cn } from '@/lib/utils'

import { PRESENCE_STATUSES, resolveStatus } from './status-meta'

const optionPillClass =
  'inline-flex cursor-pointer items-center gap-2 rounded-[3px] border border-border bg-card px-3 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary has-[:checked]:border-foreground has-[:checked]:bg-foreground has-[:checked]:text-background has-[:checked]:font-semibold has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-ring'

const DEVICE_OPTIONS: Array<{
  value: PresenceDevice
  label: string
  Icon: typeof MonitorIcon
}> = [
  { value: 'desktop', label: 'Desktop (Default)', Icon: MonitorIcon },
  { value: 'mobile', label: 'Mobile', Icon: SmartphoneIcon },
  { value: 'vr', label: 'VR Headset', Icon: GlassesIcon },
]

function resolveDevice(value: unknown): PresenceDevice {
  return value === 'mobile' || value === 'vr' ? value : 'desktop'
}

interface StatusDraft {
  status: PresenceStatus
  device: PresenceDevice
  customStatus: string
  emoji: string
}

export function StatusSettingsCard() {
  const { data: session } = useSession()
  const activeAccount = session?.status === 'authenticated' ? session.data.activeAccount : null
  const { data, isPending: isLoadingLatency } = useLatency(activeAccount)
  const updateStatus = useUpdateStatus(activeAccount)
  const formLocked = updateStatus.isPending || (isLoadingLatency && !data)

  // Null means "mirror live telemetry"; non-null holds local edits until saved
  // or until the active account changes.
  const [draft, setDraft] = useState<StatusDraft | null>(null)
  const [prevAccount, setPrevAccount] = useState(activeAccount)
  if (activeAccount !== prevAccount) {
    setPrevAccount(activeAccount)
    setDraft(null)
  }

  const liveValues: StatusDraft = {
    status: data ? resolveStatus(data.status) : 'online',
    device: data ? resolveDevice(data.device) : 'desktop',
    customStatus: typeof data?.customStatus === 'string' ? data.customStatus : '',
    emoji: typeof data?.emoji === 'string' ? data.emoji : '',
  }

  const current = draft ?? liveValues
  const dirty =
    draft !== null &&
    (current.status !== liveValues.status ||
      current.device !== liveValues.device ||
      current.customStatus !== liveValues.customStatus ||
      current.emoji !== liveValues.emoji)

  const updateDraft = (patch: Partial<StatusDraft>) => {
    setDraft((prev) => ({ ...(prev ?? liveValues), ...patch }))
  }

  const handleSave = () => {
    if (!dirty || updateStatus.isPending) return
    updateStatus.mutate(
      {
        status: current.status,
        device: current.device,
        custom_status: current.customStatus.trim(),
        emoji: current.emoji.trim(),
      },
      {
        onSuccess: () => {
          setDraft(null)
          toast.success('Status updated')
        },
        onError: (cause) =>
          toast.danger(
            cause instanceof ApiError ? cause.message : 'Could not update status',
          ),
      },
    )
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    handleSave()
  }

  useSaveShortcut(dirty && !updateStatus.isPending, handleSave)

  return (
    <Card className="flex flex-col gap-0 overflow-hidden p-0">
      <CardHeader className="border-b border-separator px-4 py-3">
        <CardTitle as="h2">Presence &amp; status</CardTitle>
        <CardDescription>Presence shown for the active account.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col justify-between p-4">
        <form id="status-settings-form" onSubmit={handleSubmit} noValidate className="space-y-4">
          <fieldset className="space-y-2" disabled={formLocked}>
            <legend className="text-xs font-semibold text-foreground">Presence</legend>
            <div className="flex flex-wrap gap-2">
              {PRESENCE_STATUSES.map((option) => (
                <label key={option.value} className={optionPillClass}>
                  <input
                    type="radio"
                    name="presence-status"
                    value={option.value}
                    checked={current.status === option.value}
                    onChange={() => updateDraft({ status: option.value })}
                    className="sr-only"
                  />
                  <span
                    aria-hidden="true"
                    className={cn('size-2 shrink-0 rounded-[1px]', option.dotClassName)}
                  />
                  {option.label}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="space-y-2" disabled={formLocked}>
            <legend className="text-xs font-semibold text-foreground">Device icon</legend>
            <div className="flex flex-wrap gap-2">
              {DEVICE_OPTIONS.map(({ value, label, Icon }) => (
                <label key={value} className={optionPillClass}>
                  <input
                    type="radio"
                    name="presence-device"
                    value={value}
                    checked={current.device === value}
                    onChange={() => updateDraft({ device: value })}
                    className="sr-only"
                  />
                  <Icon aria-hidden="true" className="size-3.5 shrink-0" />
                  {label}
                </label>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              Switching device briefly reconnects (~2s) without interrupting RPC. Mobile/VR icons
              appear while Online with no other Discord Desktop/Web session active.
            </p>
          </fieldset>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_5.5rem]">
            <div className="space-y-1.5">
              <Label htmlFor="custom-status">Custom status</Label>
              <Input
                id="custom-status"
                value={current.customStatus}
                onChange={(event) => updateDraft({ customStatus: event.target.value })}
                maxLength={128}
                placeholder="What are you up to?"
                autoComplete="off"
                disabled={formLocked}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="status-emoji">Emoji</Label>
              <Input
                id="status-emoji"
                value={current.emoji}
                onChange={(event) => updateDraft({ emoji: event.target.value })}
                maxLength={8}
                className="text-center"
                placeholder="🙂"
                autoComplete="off"
                disabled={formLocked}
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-separator pt-3">
            <span className="text-xs font-medium text-muted-foreground">
              {dirty ? 'Unsaved changes' : 'Synced with gateway'}
            </span>
            <div className="flex items-center gap-2">
              {dirty && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={updateStatus.isPending}
                  onClick={() => setDraft(null)}
                >
                  Discard
                </Button>
              )}
              <Button type="submit" size="sm" disabled={updateStatus.isPending || !dirty}>
                {updateStatus.isPending && (
                  <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
                )}
                {updateStatus.isPending ? 'Saving…' : 'Save status'}
              </Button>
            </div>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
