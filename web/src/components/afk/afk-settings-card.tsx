import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { LoaderCircleIcon, RotateCcwIcon } from 'lucide-react'

import type { AfkSettings } from '@/api/afk'
import { Badge } from '@/components/ui/badge'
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
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'
import { UnsavedChangesDialog } from '@/components/ui/unsaved-changes-dialog'
import { useUnsavedChanges } from '@/hooks/use-unsaved-changes'

interface AfkSettingsCardProps {
  settings: AfkSettings
  saving: boolean
  onSave: (settings: AfkSettings) => void
}

/** AFK master switch, auto-reply reason and mention-log toggle. */
export function AfkSettingsCard({ settings, saving, onSave }: AfkSettingsCardProps) {
  const reasonId = useId()
  const [reason, setReason] = useState(settings.reason)
  // Last server-side reason seen; the resync below then only applies real
  // remote changes instead of reverting mid-typing on every refetch.
  const serverReasonRef = useRef<string | null>(null)

  // Re-sync the local field whenever fresh server data arrives.
  useEffect(() => {
    const incoming = settings.reason
    const seen = serverReasonRef.current
    serverReasonRef.current = incoming
    if (seen === null || incoming !== seen) setReason(incoming)
  }, [settings])

  // Toggles persist immediately using the saved `settings.reason` so they
  // never silently commit a half-typed local draft.
  const commitToggle = (patch: Partial<Pick<AfkSettings, 'isOn' | 'logsEnabled'>>) => {
    onSave({ ...settings, ...patch, reason: settings.reason })
  }

  // The reason is the only explicitly-saved field here (toggles save
  // immediately); disable Save until it differs from the server value.
  const normalizedReason = reason.trim()
  const reasonDirty = normalizedReason !== settings.reason
  const unsavedPrompt = useUnsavedChanges(reasonDirty)

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!reasonDirty) return
    onSave({ ...settings, reason: normalizedReason })
  }

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <CardTitle>Status</CardTitle>
            <CardDescription>Auto-reply when someone mentions you while away.</CardDescription>
          </div>
          <Badge variant={settings.isOn ? 'default' : 'outline'}>
            {settings.isOn ? 'AFK on' : 'AFK off'}
          </Badge>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center justify-between gap-4">
          <Label
            htmlFor={`${reasonId}-on`}
            className="flex min-w-0 flex-1 flex-col items-start gap-1 text-[13px] leading-snug"
          >
            <span>Enable AFK</span>
            <span className="text-xs font-normal text-muted-foreground">
              Replies to mentions with your reason.
            </span>
          </Label>
          <Switch
            id={`${reasonId}-on`}
            className="shrink-0"
            checked={settings.isOn}
            disabled={saving}
            onCheckedChange={(checked) => commitToggle({ isOn: checked })}
            aria-label="Enable AFK"
          />
        </div>

        <Separator />

        <form onSubmit={handleSubmit} noValidate className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor={reasonId} className="text-[13px]">AFK reason</Label>
            {reasonDirty && (
              <Badge variant="outline" className="bg-warning text-warning-foreground">
                Unsaved
              </Badge>
            )}
          </div>
          <Input
            id={reasonId}
            value={reason}
            placeholder="Check my logs!"
            autoComplete="off"
            disabled={saving}
            onChange={(event) => setReason(event.target.value)}
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">Sent as the auto-reply message.</p>
            <div className="flex items-center gap-2">
              {reasonDirty && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={saving}
                  onClick={() => setReason(settings.reason)}
                >
                  <RotateCcwIcon aria-hidden="true" />
                  Discard
                </Button>
              )}
              <Button type="submit" size="sm" disabled={saving || !reasonDirty}>
                {saving && <LoaderCircleIcon aria-hidden="true" className="animate-spin" />}
                Save
              </Button>
            </div>
          </div>
        </form>

        <Separator />

        <div className="flex items-center justify-between gap-4">
          <Label
            htmlFor={`${reasonId}-logs`}
            className="flex min-w-0 flex-1 flex-col items-start gap-1 text-[13px] leading-snug"
          >
            <span>Mention logs</span>
            <span className="text-xs font-normal text-muted-foreground">
              Keep a list of who pinged you and where.
            </span>
          </Label>
          <Switch
            id={`${reasonId}-logs`}
            className="shrink-0"
            checked={settings.logsEnabled}
            disabled={saving}
            onCheckedChange={(checked) => commitToggle({ logsEnabled: checked })}
            aria-label="Enable mention logs"
          />
        </div>
      </CardContent>
      <UnsavedChangesDialog prompt={unsavedPrompt} />
    </Card>
  )
}
