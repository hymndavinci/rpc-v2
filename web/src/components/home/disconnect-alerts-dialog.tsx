import { useId, useState, type FormEvent } from 'react'
import {
  BellRingIcon,
  LoaderCircleIcon,
  SendIcon,
  Trash2Icon,
  TriangleAlertIcon,
} from 'lucide-react'
import { toast } from '@heroui/react'

import {
  useAlertConfig,
  useClearAlerts,
  useSaveAlertConfig,
  useTestAlert,
  type AlertConfig,
  type AlertEvent,
} from '@/api/accounts-alerts'
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '@/components/ui/alert'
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
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import { StatusPill, type StatusTone } from '@/components/ui/status-badge'
import { Switch } from '@/components/ui/switch'
import { friendlyErrorMessage } from '@/lib/errors'
import { formatDateTime } from '@/lib/format'

const MIN_COOLDOWN_SEC = 5
const MAX_COOLDOWN_SEC = 3600

const DISCORD_WEBHOOK_HOSTS = new Set([
  'discord.com',
  'canary.discord.com',
  'ptb.discord.com',
  'discordapp.com',
])

function isValidDiscordWebhookUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'https:') return false
    if (!DISCORD_WEBHOOK_HOSTS.has(parsed.hostname)) return false
    return /^\/api\/(v\d+\/)?webhooks\/\d+\/[^/]+/.test(parsed.pathname)
  } catch {
    return false
  }
}

function alertLevelMeta(level: AlertEvent['level']): { tone: StatusTone; label: string } {
  switch (level) {
    case 'error':
      return { tone: 'dnd', label: 'Error' }
    case 'warn':
      return { tone: 'idle', label: 'Warn' }
    default:
      return { tone: 'info', label: 'Info' }
  }
}

interface DisconnectAlertsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

function AlertsDialogForm({
  config,
  onClose,
}: {
  config: AlertConfig
  onClose: () => void
}) {
  const idPrefix = useId()
  const saveConfig = useSaveAlertConfig()
  const testAlert = useTestAlert()
  const clearAlerts = useClearAlerts()

  const [enabled, setEnabled] = useState(config.enabled)
  const [useDefaultWebhook, setUseDefaultWebhook] = useState(config.useDefaultWebhook)
  const [webhookUrl, setWebhookUrl] = useState('')
  const [clearSavedWebhook, setClearSavedWebhook] = useState(false)
  const [notifyDisconnect, setNotifyDisconnect] = useState(config.notifyDisconnect)
  const [notifyReconnect, setNotifyReconnect] = useState(config.notifyReconnect)
  const [notifyStreamDrop, setNotifyStreamDrop] = useState(config.notifyStreamDrop)
  const [cooldownText, setCooldownText] = useState(String(config.cooldownSec))
  const [webhookError, setWebhookError] = useState<string | null>(null)
  const [cooldownError, setCooldownError] = useState<string | null>(null)

  const busy = saveConfig.isPending || testAlert.isPending || clearAlerts.isPending

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (busy) return

    const trimmedWebhook = webhookUrl.trim()
    const trimmedCooldown = cooldownText.trim()
    let hasError = false

    if (trimmedWebhook !== '' && !isValidDiscordWebhookUrl(trimmedWebhook)) {
      setWebhookError('Enter a valid Discord webhook URL (https://discord.com/api/webhooks/...).')
      hasError = true
    } else {
      setWebhookError(null)
    }

    const parsedCooldown = /^\d+$/.test(trimmedCooldown)
      ? Number.parseInt(trimmedCooldown, 10)
      : Number.NaN
    if (
      !Number.isFinite(parsedCooldown) ||
      parsedCooldown < MIN_COOLDOWN_SEC ||
      parsedCooldown > MAX_COOLDOWN_SEC
    ) {
      setCooldownError(
        `Cooldown must be between ${MIN_COOLDOWN_SEC} and ${MAX_COOLDOWN_SEC} seconds.`,
      )
      hasError = true
    } else {
      setCooldownError(null)
    }

    if (hasError) return

    const payload = {
      enabled,
      useDefaultWebhook,
      notifyDisconnect,
      notifyReconnect,
      notifyStreamDrop,
      cooldownSec: parsedCooldown,
      ...(trimmedWebhook !== ''
        ? { webhookUrl: trimmedWebhook }
        : clearSavedWebhook
          ? { webhookUrl: '' }
          : {}),
    }

    saveConfig.mutate(payload, {
      onSuccess: () => {
        setWebhookUrl('')
        setClearSavedWebhook(false)
        toast.success('Disconnect alert settings saved')
      },
      onError: (cause) => {
        toast.danger(friendlyErrorMessage(cause, 'Could not save alert settings.'))
      },
    })
  }

  const handleTest = () => {
    if (busy) return
    testAlert.mutate(undefined, {
      onSuccess: (response) => {
        if (response.delivered) {
          toast.success(response.message || 'Test alert delivered')
        } else {
          toast.warning(response.message || 'Test alert recorded (no webhook configured)')
        }
      },
      onError: (cause) => {
        toast.danger(friendlyErrorMessage(cause, 'Could not send test alert.'))
      },
    })
  }

  const handleClear = () => {
    if (busy || config.recentAlerts.length === 0) return
    clearAlerts.mutate(undefined, {
      onSuccess: () => {
        toast.success('Recent alert history cleared')
      },
      onError: (cause) => {
        toast.danger(friendlyErrorMessage(cause, 'Could not clear alert history.'))
      },
    })
  }

  return (
    <div className="space-y-4">
      <form onSubmit={handleSubmit} noValidate className="space-y-3.5">
        <fieldset disabled={busy} className="space-y-3.5">
          <div className="flex items-center justify-between gap-4 rounded-[3px] border border-separator bg-secondary/40 px-3 py-2.5">
            <Label
              htmlFor={`${idPrefix}-enabled`}
              className="flex min-w-0 flex-1 flex-col items-start gap-0.5 text-sm leading-snug"
            >
              <span>Enable disconnect alerts</span>
              <span className="text-xs font-normal text-muted-foreground">
                Emit live notifications and Discord webhook messages on connection changes.
              </span>
            </Label>
            <Switch
              id={`${idPrefix}-enabled`}
              className="shrink-0"
              checked={enabled}
              onCheckedChange={setEnabled}
              aria-label="Enable disconnect alerts"
            />
          </div>

          <div className="space-y-2.5 rounded-[3px] border border-separator p-3">
            <div className="flex items-center justify-between gap-4">
              <Label
                htmlFor={`${idPrefix}-default-wh`}
                className="flex min-w-0 flex-1 flex-col items-start gap-0.5 text-xs leading-snug"
              >
                <span className="font-semibold text-foreground">Use default .env webhook</span>
                <span className="font-normal text-muted-foreground">
                  {config.hasDefaultWebhook
                    ? 'Default webhook is configured in environment.'
                    : 'No default webhook configured in .env.'}
                </span>
              </Label>
              <Switch
                id={`${idPrefix}-default-wh`}
                size="sm"
                className="shrink-0"
                checked={useDefaultWebhook}
                onCheckedChange={setUseDefaultWebhook}
                aria-label="Use default .env webhook"
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor={`${idPrefix}-webhook`} className="text-xs">
                  Custom Discord webhook URL
                </Label>
                {config.hasCustomWebhook && !clearSavedWebhook && (
                  <button
                    type="button"
                    onClick={() => {
                      setClearSavedWebhook(true)
                      setWebhookUrl('')
                      setWebhookError(null)
                    }}
                    className="text-xs font-medium text-destructive underline-offset-2 hover:underline"
                  >
                    Remove saved
                  </button>
                )}
              </div>
              <Input
                id={`${idPrefix}-webhook`}
                type="url"
                value={webhookUrl}
                onChange={(event) => {
                  setWebhookUrl(event.target.value)
                  if (clearSavedWebhook) setClearSavedWebhook(false)
                  if (webhookError) setWebhookError(null)
                }}
                aria-invalid={Boolean(webhookError)}
                aria-describedby={
                  webhookError ? `${idPrefix}-webhook-error` : `${idPrefix}-webhook-hint`
                }
                placeholder={
                  config.hasCustomWebhook && !clearSavedWebhook && config.webhookPreview
                    ? config.webhookPreview
                    : 'https://discord.com/api/webhooks/...'
                }
                autoComplete="off"
                className="font-mono text-xs"
              />
              {webhookError ? (
                <p
                  id={`${idPrefix}-webhook-error`}
                  role="alert"
                  className="text-xs text-destructive"
                >
                  {webhookError}
                </p>
              ) : (
                <p id={`${idPrefix}-webhook-hint`} className="text-xs text-muted-foreground">
                  {clearSavedWebhook
                    ? 'Saved custom webhook will be removed when you save.'
                    : config.hasCustomWebhook
                      ? 'Leave blank to keep the saved webhook URL.'
                      : 'Discord webhooks only (discord.com / discordapp.com).'}
                </p>
              )}
            </div>
          </div>

          <div className="divide-y divide-separator rounded-[3px] border border-separator">
            <div className="flex items-center justify-between gap-4 px-3 py-2">
              <Label
                htmlFor={`${idPrefix}-disc`}
                className="min-w-0 flex-1 text-xs leading-snug font-medium text-foreground"
              >
                Notify on disconnect
              </Label>
              <Switch
                id={`${idPrefix}-disc`}
                size="sm"
                className="shrink-0"
                checked={notifyDisconnect}
                onCheckedChange={setNotifyDisconnect}
                aria-label="Notify on disconnect"
              />
            </div>
            <div className="flex items-center justify-between gap-4 px-3 py-2">
              <Label
                htmlFor={`${idPrefix}-reconn`}
                className="min-w-0 flex-1 text-xs leading-snug font-medium text-foreground"
              >
                Notify on reconnect
              </Label>
              <Switch
                id={`${idPrefix}-reconn`}
                size="sm"
                className="shrink-0"
                checked={notifyReconnect}
                onCheckedChange={setNotifyReconnect}
                aria-label="Notify on reconnect"
              />
            </div>
            <div className="flex items-center justify-between gap-4 px-3 py-2">
              <Label
                htmlFor={`${idPrefix}-stream`}
                className="min-w-0 flex-1 text-xs leading-snug font-medium text-foreground"
              >
                Notify on stream drop
              </Label>
              <Switch
                id={`${idPrefix}-stream`}
                size="sm"
                className="shrink-0"
                checked={notifyStreamDrop}
                onCheckedChange={setNotifyStreamDrop}
                aria-label="Notify on stream drop"
              />
            </div>
          </div>

          <div className="space-y-1">
            <Label htmlFor={`${idPrefix}-cooldown`} className="text-xs">
              Cooldown (seconds)
            </Label>
            <Input
              id={`${idPrefix}-cooldown`}
              type="number"
              min={MIN_COOLDOWN_SEC}
              max={MAX_COOLDOWN_SEC}
              step={1}
              value={cooldownText}
              onChange={(event) => {
                setCooldownText(event.target.value)
                if (cooldownError) setCooldownError(null)
              }}
              aria-invalid={Boolean(cooldownError)}
              className="font-mono text-xs tabular-nums"
            />
            {cooldownError ? (
              <p role="alert" className="text-xs text-destructive">
                {cooldownError}
              </p>
            ) : (
              <p className="text-xs text-muted-foreground">
                Minimum interval between duplicate alerts per account ({MIN_COOLDOWN_SEC}–
                {MAX_COOLDOWN_SEC}s).
              </p>
            )}
          </div>
        </fieldset>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
          <Button type="button" variant="outline" size="sm" disabled={busy} onClick={handleTest}>
            {testAlert.isPending ? (
              <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
            ) : (
              <SendIcon aria-hidden="true" className="size-3.5" />
            )}
            Send test alert
          </Button>
          <Button type="submit" size="sm" disabled={busy}>
            {saveConfig.isPending && (
              <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
            )}
            Save settings
          </Button>
        </div>
      </form>

      <Separator />

      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-xs font-semibold text-foreground">
            Recent alerts{' '}
            <span className="font-mono tabular-nums text-muted-foreground">
              ({config.recentAlerts.length})
            </span>
          </h3>
          <Button
            type="button"
            variant="ghost"
            size="xs"
            disabled={busy || config.recentAlerts.length === 0}
            onClick={handleClear}
          >
            {clearAlerts.isPending ? (
              <LoaderCircleIcon aria-hidden="true" className="size-3 animate-spin" />
            ) : (
              <Trash2Icon aria-hidden="true" className="size-3" />
            )}
            Clear
          </Button>
        </div>

        {config.recentAlerts.length === 0 ? (
          <div
            role="status"
            className="flex items-center justify-center gap-2 rounded-[3px] border border-dashed border-separator bg-secondary/30 py-4 text-xs text-muted-foreground"
          >
            <BellRingIcon aria-hidden="true" className="size-3.5" />
            No alerts recorded yet.
          </div>
        ) : (
          <ScrollArea className="max-h-44 rounded-[3px] border border-separator bg-background">
            <ul role="list" className="divide-y divide-separator">
              {config.recentAlerts.map((entry) => {
                const level = alertLevelMeta(entry.level)
                return (
                  <li key={entry.id} className="space-y-1 px-3 py-2 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-1.5">
                        <StatusPill tone={level.tone} label={level.label} />
                        <span className="truncate font-semibold text-foreground">
                          {entry.title}
                        </span>
                      </div>
                      <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                        {formatDateTime(entry.ts)}
                      </span>
                    </div>
                    <p className="wrap-anywhere text-xs text-muted-foreground">
                      <span className="font-mono font-medium text-foreground">
                        {entry.username}
                      </span>
                      {entry.detail ? ` — ${entry.detail}` : ''}
                    </p>
                  </li>
                )
              })}
            </ul>
          </ScrollArea>
        )}
      </div>

      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>
          Close
        </Button>
      </DialogFooter>
    </div>
  )
}

export function DisconnectAlertsDialog({
  open,
  onOpenChange,
}: DisconnectAlertsDialogProps) {
  const { data, isPending, isError, error, refetch } = useAlertConfig(open)

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Disconnect alerts</DialogTitle>
          <DialogDescription>
            Receive toast and Discord webhook alerts when an account disconnects, reconnects, or
            drops a stream.
          </DialogDescription>
        </DialogHeader>

        {isPending ? (
          <div aria-busy="true" aria-label="Loading alert settings" className="space-y-3 py-2">
            <Skeleton className="h-12 w-full rounded-[3px]" />
            <Skeleton className="h-24 w-full rounded-[3px]" />
            <Skeleton className="h-20 w-full rounded-[3px]" />
          </div>
        ) : isError ? (
          <Alert variant="destructive">
            <TriangleAlertIcon aria-hidden="true" />
            <AlertTitle>Alert settings unavailable</AlertTitle>
            <AlertDescription>
              {friendlyErrorMessage(error, 'Could not load disconnect alert settings.')}
            </AlertDescription>
            <AlertAction>
              <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>
                Retry
              </Button>
            </AlertAction>
          </Alert>
        ) : data ? (
          <AlertsDialogForm
            key={`${data.enabled}-${data.useDefaultWebhook}-${data.hasCustomWebhook}-${data.cooldownSec}-${data.notifyDisconnect}-${data.notifyReconnect}-${data.notifyStreamDrop}`}
            config={data}
            onClose={() => onOpenChange(false)}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
