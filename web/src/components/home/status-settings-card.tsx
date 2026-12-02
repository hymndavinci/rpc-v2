import { useEffect, useState, type FormEvent } from 'react'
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
import { cn } from '@/lib/utils'

import { PRESENCE_STATUSES, resolveStatus } from './status-badge'
import { PresenceIdentity } from './presence-identity'

const radioOptionClass =
  'flex cursor-pointer items-center gap-2 rounded-md border border-input bg-background px-2 py-1 text-xs font-medium transition-colors has-[:checked]:border-ring has-[:checked]:bg-accent-soft has-[:focus-visible]:ring-3 has-[:focus-visible]:ring-ring/50'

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

export function StatusSettingsCard() {
  const { data: session } = useSession()
  const activeAccount = session?.status === 'authenticated' ? session.data.activeAccount : null
  const { data } = useLatency(activeAccount)
  const updateStatus = useUpdateStatus(activeAccount)

  const [status, setStatus] = useState<PresenceStatus>('online')
  const [device, setDevice] = useState<PresenceDevice>('desktop')
  const [customStatus, setCustomStatus] = useState('')
  const [emoji, setEmoji] = useState('')
  const [dirty, setDirty] = useState(false)

  // Mirror live telemetry into the form until the user edits a field, so a
  // switch of the active account refreshes the values instead of leaving
  // stale ones behind.
  useEffect(() => {
    if (!data || dirty) return
    setStatus(resolveStatus(data.status))
    setDevice(resolveDevice(data.device))
    setCustomStatus(typeof data.customStatus === 'string' ? data.customStatus : '')
    setEmoji(typeof data.emoji === 'string' ? data.emoji : '')
  }, [data, dirty])

  // A dirty flag left over from the previous account would freeze the form
  // on stale values (the mirror effect above bails out while dirty), so
  // switching accounts resets it and lets the new telemetry flow in.
  // Render-phase adjustment (the documented "adjust state when a prop
  // changes" pattern): React re-renders before committing, so no stale
  // frame is ever painted.
  const [prevAccount, setPrevAccount] = useState(activeAccount)
  if (activeAccount !== prevAccount) {
    setPrevAccount(activeAccount)
    setDirty(false)
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    updateStatus.mutate(
      { status, device, custom_status: customStatus.trim(), emoji: emoji.trim() },
      {
        onSuccess: () => {
          // The form now matches the server; a further Save would be a no-op.
          setDirty(false)
          toast.success('Status updated')
        },
        onError: (cause) =>
          toast.danger(
            cause instanceof ApiError ? cause.message : 'Could not update status',
          ),
      },
    )
  }

  return (
    <Card className="gap-2 p-3">
      <CardHeader>
        <CardTitle>
          <h2>Status settings</h2>
        </CardTitle>
        <CardDescription>Presence shown for the active account.</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="mb-4 rounded-md border bg-default/30 p-3">
          <PresenceIdentity />
        </div>
        <form onSubmit={handleSubmit} noValidate className="space-y-3">
          <fieldset className="space-y-2" disabled={updateStatus.isPending}>
            <legend className="text-sm font-medium">Presence</legend>
            <div className="flex flex-wrap gap-2">
              {PRESENCE_STATUSES.map((option) => (
                <label key={option.value} className={radioOptionClass}>
                  <input
                    type="radio"
                    name="presence-status"
                    value={option.value}
                    checked={status === option.value}
                    onChange={() => {
                      setDirty(true)
                      setStatus(option.value)
                    }}
                    className="sr-only"
                  />
                  <span
                    aria-hidden="true"
                    className={cn('size-2 rounded-full', option.dotClassName)}
                  />
                  {option.label}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="space-y-2" disabled={updateStatus.isPending}>
            <legend className="text-sm font-medium">Device icon</legend>
            <div className="flex flex-wrap gap-2">
              {DEVICE_OPTIONS.map(({ value, label, Icon }) => (
                <label key={value} className={radioOptionClass}>
                  <input
                    type="radio"
                    name="presence-device"
                    value={value}
                    checked={device === value}
                    onChange={() => {
                      setDirty(true)
                      setDevice(value)
                    }}
                    className="sr-only"
                  />
                  <Icon aria-hidden="true" className="size-3.5 text-muted-foreground" />
                  {label}
                </label>
              ))}
            </div>
            {device !== 'desktop' && (
              <p className="text-xs text-muted-foreground">
                Mengganti device akan reconnect singkat (~2 dtk) tanpa mengganggu RPC. Ikon VR/Mobile muncul saat status Online dan tidak ada sesi Discord Desktop/Web lain yang aktif.
              </p>
            )}
          </fieldset>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_5.5rem]">
            <div className="space-y-1">
              <Label htmlFor="custom-status">Custom status</Label>
              <Input
                id="custom-status"
                value={customStatus}
                onChange={(event) => {
                  setDirty(true)
                  setCustomStatus(event.target.value)
                }}
                maxLength={128}
                placeholder="What are you up to?"
                autoComplete="off"
                disabled={updateStatus.isPending}
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="status-emoji">Emoji</Label>
              <Input
                id="status-emoji"
                value={emoji}
                onChange={(event) => {
                  setDirty(true)
                  setEmoji(event.target.value)
                }}
                maxLength={8}
                className="text-center"
                placeholder="🙂"
                autoComplete="off"
                disabled={updateStatus.isPending}
              />
            </div>
          </div>

          <div className="flex justify-end">
            <Button type="submit" disabled={updateStatus.isPending || !dirty}>
              {updateStatus.isPending && (
                <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
              )}
              {updateStatus.isPending ? 'Saving…' : 'Save status'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  )
}
