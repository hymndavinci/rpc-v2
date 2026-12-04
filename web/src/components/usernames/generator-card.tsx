import { useId, useState, type FormEvent } from 'react'
import {
  DicesIcon,
  LoaderCircleIcon,
  PlusIcon,
  SearchIcon,
  SlidersHorizontalIcon,
  Trash2Icon,
  TriangleAlertIcon,
} from 'lucide-react'

import type {
  GenerateUsernamesInput,
  GeneratorCharset,
  GeneratorMode,
  UsernameWatchConfigPatch,
} from '@/api/username-watch'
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
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { formatNumber } from '@/lib/format'

const MIN_COUNT = 1
const MAX_COUNT = 50_000
const MIN_LENGTH = 3
const MAX_LENGTH = 8
const MIN_DELAY_MS = 1500
const MAX_DELAY_MS = 60_000
const MIN_COOLDOWN_EVERY = 0
const MAX_COOLDOWN_EVERY = 5000
const MIN_COOLDOWN_MINUTES = 1
const MAX_COOLDOWN_MINUTES = 120

interface GeneratorCardProps {
  delayMs: number
  notifyWebhook: boolean
  cooldownEvery: number
  cooldownMinutes: number
  checksSinceCooldown: number
  totalQueued: number
  remaining: number
  generating: boolean
  adding: boolean
  checkingOne: boolean
  savingConfig: boolean
  clearingQueue: boolean
  onGenerate: (input: GenerateUsernamesInput) => void
  onCheckOne: (username: string, onDone?: () => void) => void
  onAddManual: (usernames: string, onDone?: () => void) => void
  onSaveConfig: (patch: UsernameWatchConfigPatch) => void
  onClearQueue: () => void
}

interface PacingConfigFormProps {
  delayMs: number
  notifyWebhook: boolean
  cooldownEvery: number
  cooldownMinutes: number
  checksSinceCooldown: number
  totalQueued: number
  savingConfig: boolean
  clearingQueue: boolean
  onSaveConfig: (patch: UsernameWatchConfigPatch) => void
  onClearQueue: () => void
}

function PacingConfigForm({
  delayMs,
  notifyWebhook,
  cooldownEvery,
  cooldownMinutes,
  checksSinceCooldown,
  totalQueued,
  savingConfig,
  clearingQueue,
  onSaveConfig,
  onClearQueue,
}: PacingConfigFormProps) {
  const idPrefix = useId()
  const [delayText, setDelayText] = useState(String(delayMs))
  const [cooldownEveryText, setCooldownEveryText] = useState(String(cooldownEvery))
  const [cooldownMinutesText, setCooldownMinutesText] = useState(String(cooldownMinutes))
  const [webhookEnabled, setWebhookEnabled] = useState(notifyWebhook)
  const [delayError, setDelayError] = useState<string | null>(null)
  const [cooldownError, setCooldownError] = useState<string | null>(null)

  const parsedDelay = /^\d+$/.test(delayText.trim())
    ? Number.parseInt(delayText.trim(), 10)
    : Number.NaN
  const parsedCooldownEvery = /^\d+$/.test(cooldownEveryText.trim())
    ? Number.parseInt(cooldownEveryText.trim(), 10)
    : Number.NaN
  const parsedCooldownMinutes = /^\d+$/.test(cooldownMinutesText.trim())
    ? Number.parseInt(cooldownMinutesText.trim(), 10)
    : Number.NaN

  const isDirty =
    parsedDelay !== delayMs ||
    parsedCooldownEvery !== cooldownEvery ||
    parsedCooldownMinutes !== cooldownMinutes ||
    webhookEnabled !== notifyWebhook

  const checksPerMinute =
    Number.isFinite(parsedDelay) && parsedDelay >= MIN_DELAY_MS
      ? Math.round((60_000 / parsedDelay) * 10) / 10
      : null

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (savingConfig) return
    if (
      !Number.isFinite(parsedDelay) ||
      parsedDelay < MIN_DELAY_MS ||
      parsedDelay > MAX_DELAY_MS
    ) {
      setDelayError(
        `Enter a delay between ${formatNumber(MIN_DELAY_MS)} and ${formatNumber(MAX_DELAY_MS)} ms.`,
      )
      return
    }
    if (
      !Number.isFinite(parsedCooldownEvery) ||
      parsedCooldownEvery < MIN_COOLDOWN_EVERY ||
      parsedCooldownEvery > MAX_COOLDOWN_EVERY
    ) {
      setCooldownError(
        `Auto-cooldown interval must be between ${MIN_COOLDOWN_EVERY} (off) and ${formatNumber(MAX_COOLDOWN_EVERY)} checks.`,
      )
      return
    }
    if (
      !Number.isFinite(parsedCooldownMinutes) ||
      parsedCooldownMinutes < MIN_COOLDOWN_MINUTES ||
      parsedCooldownMinutes > MAX_COOLDOWN_MINUTES
    ) {
      setCooldownError(
        `Cooldown rest must be between ${MIN_COOLDOWN_MINUTES} and ${MAX_COOLDOWN_MINUTES} minutes.`,
      )
      return
    }
    setDelayError(null)
    setCooldownError(null)
    onSaveConfig({
      delayMs: parsedDelay,
      notifyWebhook: webhookEnabled,
      cooldownEvery: parsedCooldownEvery,
      cooldownMinutes: parsedCooldownMinutes,
    })
  }

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <SlidersHorizontalIcon
            aria-hidden="true"
            className="size-3.5 text-muted-foreground"
          />
          <h3 className="text-xs font-semibold text-foreground">Pacing &amp; Alerts</h3>
        </div>
        {isDirty && (
          <Badge variant="outline" className="bg-warning text-warning-foreground">
            Unsaved
          </Badge>
        )}
      </div>

      <div className="space-y-1">
        <Label htmlFor={`${idPrefix}-delay`} className="text-xs">
          Check delay (ms)
        </Label>
        <Input
          id={`${idPrefix}-delay`}
          type="number"
          min={MIN_DELAY_MS}
          max={MAX_DELAY_MS}
          step={250}
          value={delayText}
          disabled={savingConfig}
          onChange={(event) => {
            setDelayText(event.target.value)
            if (delayError) setDelayError(null)
          }}
          aria-invalid={Boolean(delayError)}
          className="font-mono text-xs tabular-nums"
        />
        {delayError ? (
          <p role="alert" className="text-xs text-destructive">
            {delayError}
          </p>
        ) : (
          <p className="font-mono text-xs tabular-nums text-muted-foreground">
            {checksPerMinute !== null
              ? `~${checksPerMinute} checks/min · safe range 1,500–60,000 ms`
              : 'Range: 1,500–60,000 ms (default 3,000 ms)'}
          </p>
        )}
      </div>

      <div className="space-y-2">
        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
          <div className="flex flex-col justify-between gap-1">
            <Label htmlFor={`${idPrefix}-cooldown-every`} className="text-xs leading-snug">
              Cooldown every (checks)
            </Label>
            <Input
              id={`${idPrefix}-cooldown-every`}
              type="number"
              min={MIN_COOLDOWN_EVERY}
              max={MAX_COOLDOWN_EVERY}
              step={10}
              value={cooldownEveryText}
              disabled={savingConfig}
              onChange={(event) => {
                setCooldownEveryText(event.target.value)
                if (cooldownError) setCooldownError(null)
              }}
              aria-invalid={Boolean(cooldownError)}
              className="font-mono text-xs tabular-nums"
            />
          </div>

          <div className="flex flex-col justify-between gap-1">
            <Label htmlFor={`${idPrefix}-cooldown-mins`} className="text-xs leading-snug">
              Rest duration (minutes)
            </Label>
            <Input
              id={`${idPrefix}-cooldown-mins`}
              type="number"
              min={MIN_COOLDOWN_MINUTES}
              max={MAX_COOLDOWN_MINUTES}
              step={1}
              value={cooldownMinutesText}
              disabled={savingConfig || parsedCooldownEvery === 0}
              onChange={(event) => {
                setCooldownMinutesText(event.target.value)
                if (cooldownError) setCooldownError(null)
              }}
              aria-invalid={Boolean(cooldownError)}
              className="font-mono text-xs tabular-nums"
            />
          </div>
        </div>
        {cooldownError ? (
          <p role="alert" className="text-xs text-destructive">
            {cooldownError}
          </p>
        ) : (
          <p className="font-mono text-xs tabular-nums text-muted-foreground">
            {parsedCooldownEvery === 0
              ? 'Auto-cooldown off (set 1–5,000 to rest your IP & account)'
              : Number.isFinite(parsedCooldownEvery) && Number.isFinite(parsedCooldownMinutes)
                ? `Rest ${parsedCooldownMinutes}m every ${formatNumber(parsedCooldownEvery)} checks${cooldownEvery > 0 ? ` · batch ${formatNumber(checksSinceCooldown)}/${formatNumber(cooldownEvery)}` : ''}`
                : '0 = off · default 50 checks / 5 min rest'}
          </p>
        )}
      </div>

      <div className="flex items-center justify-between gap-3 rounded-[3px] border border-separator px-3 py-2">
        <div className="min-w-0">
          <Label
            htmlFor={`${idPrefix}-webhook`}
            className="text-xs font-medium text-foreground"
          >
            Discord Webhook alert on hit
          </Label>
          <p className="text-xs text-muted-foreground">
            Send an alert to your configured webhook when a handle is open.
          </p>
        </div>
        <Switch
          id={`${idPrefix}-webhook`}
          size="sm"
          checked={webhookEnabled}
          disabled={savingConfig}
          onCheckedChange={setWebhookEnabled}
          aria-label="Discord Webhook alert on hit"
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={clearingQueue || totalQueued === 0}
              className="text-destructive hover:text-destructive"
            >
              <Trash2Icon aria-hidden="true" className="size-3.5" />
              Clear Queue
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent size="sm">
            <AlertDialogHeader>
              <AlertDialogMedia>
                <TriangleAlertIcon aria-hidden="true" />
              </AlertDialogMedia>
              <AlertDialogTitle>Clear username queue?</AlertDialogTitle>
              <AlertDialogDescription>
                This will remove all {formatNumber(totalQueued)} queued usernames and reset
                queue progress. Discovered available usernames will be kept.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                disabled={clearingQueue}
                onClick={onClearQueue}
              >
                Clear queue
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <Button type="submit" size="sm" disabled={savingConfig || !isDirty}>
          {savingConfig && (
            <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
          )}
          Save Settings
        </Button>
      </div>
    </form>
  )
}

export function GeneratorCard({
  delayMs,
  notifyWebhook,
  cooldownEvery,
  cooldownMinutes,
  checksSinceCooldown,
  totalQueued,
  remaining,
  generating,
  adding,
  checkingOne,
  savingConfig,
  clearingQueue,
  onGenerate,
  onCheckOne,
  onAddManual,
  onSaveConfig,
  onClearQueue,
}: GeneratorCardProps) {
  const idPrefix = useId()

  const [countText, setCountText] = useState('50000')
  const [lengthText, setLengthText] = useState('4')
  const [charset, setCharset] = useState<GeneratorCharset>('alnum')
  const [mode, setMode] = useState<GeneratorMode>('replace')
  const [genError, setGenError] = useState<string | null>(null)

  const [singleName, setSingleName] = useState('')
  const [manualText, setManualText] = useState('')

  const charsetShortLabel =
    charset === 'alnum' ? 'a-z0-9' : charset === 'pronounceable' ? 'pronounceable' : 'a-z'

  const handleQuickGenerate = () => {
    setGenError(null)
    setCountText('50000')
    setLengthText('4')
    onGenerate({
      count: 50_000,
      length: 4,
      charset,
      mode,
    })
  }

  const handleCustomGenerate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (generating) return

    const count = /^\d+$/.test(countText.trim())
      ? Number.parseInt(countText.trim(), 10)
      : Number.NaN
    const length = /^\d+$/.test(lengthText.trim())
      ? Number.parseInt(lengthText.trim(), 10)
      : Number.NaN

    if (!Number.isFinite(count) || count < MIN_COUNT || count > MAX_COUNT) {
      setGenError(
        `Count must be between ${formatNumber(MIN_COUNT)} and ${formatNumber(MAX_COUNT)}.`,
      )
      return
    }
    if (!Number.isFinite(length) || length < MIN_LENGTH || length > MAX_LENGTH) {
      setGenError(`Length must be between ${MIN_LENGTH} and ${MAX_LENGTH} characters.`)
      return
    }

    setGenError(null)
    onGenerate({ count, length, charset, mode })
  }

  const handleCheckOneSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmed = singleName.trim()
    if (!trimmed || checkingOne) return
    onCheckOne(trimmed, () => setSingleName(''))
  }

  const handleAddManualSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const trimmed = manualText.trim()
    if (!trimmed || adding) return
    onAddManual(trimmed, () => setManualText(''))
  }

  return (
    <Card className="flex flex-col gap-0 overflow-hidden p-0">
      <CardHeader className="border-b border-separator px-4 py-3">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <CardTitle as="h2">Generator &amp; Watchlist</CardTitle>
            <CardDescription>
              Build a random queue, test a single handle, or tune check pacing.
            </CardDescription>
          </div>
          <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
            {formatNumber(remaining)} queued
          </span>
        </div>
      </CardHeader>

      <CardContent className="space-y-4 p-4">
        <div className="space-y-3">
          <Button
            type="button"
            size="sm"
            disabled={generating}
            onClick={handleQuickGenerate}
            className="h-auto min-h-8 w-full justify-center py-1.5 text-center whitespace-normal"
          >
            {generating ? (
              <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
            ) : (
              <DicesIcon aria-hidden="true" className="size-3.5" />
            )}
            Generate 50,000 (4-char · {charsetShortLabel})
          </Button>

          <form onSubmit={handleCustomGenerate} noValidate className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
              <div className="space-y-1">
                <Label htmlFor={`${idPrefix}-count`} className="text-xs">
                  Count (1–50,000)
                </Label>
                <Input
                  id={`${idPrefix}-count`}
                  type="number"
                  min={MIN_COUNT}
                  max={MAX_COUNT}
                  step={100}
                  value={countText}
                  disabled={generating}
                  onChange={(event) => {
                    setCountText(event.target.value)
                    if (genError) setGenError(null)
                  }}
                  className="font-mono text-xs tabular-nums"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor={`${idPrefix}-length`} className="text-xs">
                  Length (3–8)
                </Label>
                <Input
                  id={`${idPrefix}-length`}
                  type="number"
                  min={MIN_LENGTH}
                  max={MAX_LENGTH}
                  step={1}
                  value={lengthText}
                  disabled={generating}
                  onChange={(event) => {
                    setLengthText(event.target.value)
                    if (genError) setGenError(null)
                  }}
                  className="font-mono text-xs tabular-nums"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
              <div className="space-y-1">
                <Label htmlFor={`${idPrefix}-charset`} className="text-xs">
                  Charset
                </Label>
                <Select
                  value={charset}
                  disabled={generating}
                  onValueChange={(value) => {
                    if (
                      value === 'letters' ||
                      value === 'alnum' ||
                      value === 'pronounceable'
                    ) {
                      setCharset(value)
                    }
                  }}
                >
                  <SelectTrigger id={`${idPrefix}-charset`} size="sm" className="w-full">
                    <SelectValue placeholder="Choose charset" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="letters">Letters a-z</SelectItem>
                    <SelectItem value="alnum">Alphanumeric a-z0-9</SelectItem>
                    <SelectItem value="pronounceable">Pronounceable</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label htmlFor={`${idPrefix}-mode`} className="text-xs">
                  Mode
                </Label>
                <Select
                  value={mode}
                  disabled={generating}
                  onValueChange={(value) => {
                    if (value === 'replace' || value === 'append') {
                      setMode(value)
                    }
                  }}
                >
                  <SelectTrigger id={`${idPrefix}-mode`} size="sm" className="w-full">
                    <SelectValue placeholder="Queue mode" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="replace">Replace queue</SelectItem>
                    <SelectItem value="append">Append to queue</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            {genError && (
              <p role="alert" className="text-xs text-destructive">
                {genError}
              </p>
            )}

            <Button
              type="submit"
              variant="outline"
              size="sm"
              disabled={generating}
              className="w-full justify-center"
            >
              {generating && (
                <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
              )}
              Generate Queue
            </Button>
          </form>
        </div>

        <Separator />

        <form onSubmit={handleCheckOneSubmit} className="space-y-1.5">
          <Label htmlFor={`${idPrefix}-check-one`} className="text-xs font-semibold">
            Instant Single Check
          </Label>
          <div className="flex items-center gap-2">
            <Input
              id={`${idPrefix}-check-one`}
              value={singleName}
              disabled={checkingOne}
              onChange={(event) => setSingleName(event.target.value)}
              placeholder="e.g. qzxp"
              autoComplete="off"
              spellCheck={false}
              className="font-mono text-xs"
            />
            <Button
              type="submit"
              variant="outline"
              size="sm"
              disabled={checkingOne || singleName.trim() === ''}
              className="shrink-0"
            >
              {checkingOne ? (
                <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
              ) : (
                <SearchIcon aria-hidden="true" className="size-3.5" />
              )}
              Check
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Tests one handle immediately and logs the outcome to the feed.
          </p>
        </form>

        <Separator />

        <form onSubmit={handleAddManualSubmit} className="space-y-2">
          <Label htmlFor={`${idPrefix}-manual`} className="text-xs font-semibold">
            Add Custom Usernames
          </Label>
          <Textarea
            id={`${idPrefix}-manual`}
            rows={3}
            value={manualText}
            disabled={adding}
            onChange={(event) => setManualText(event.target.value)}
            placeholder="Paste usernames separated by newlines, spaces, or commas..."
            spellCheck={false}
            className="font-mono text-xs"
          />
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-muted-foreground">
              Duplicates &amp; invalid handles are skipped.
            </span>
            <Button
              type="submit"
              variant="outline"
              size="sm"
              disabled={adding || manualText.trim() === ''}
              className="shrink-0"
            >
              {adding ? (
                <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
              ) : (
                <PlusIcon aria-hidden="true" className="size-3.5" />
              )}
              Add to Queue
            </Button>
          </div>
        </form>

        <Separator />

        <PacingConfigForm
          key={`${delayMs}|${notifyWebhook}|${cooldownEvery}|${cooldownMinutes}`}
          delayMs={delayMs}
          notifyWebhook={notifyWebhook}
          cooldownEvery={cooldownEvery}
          cooldownMinutes={cooldownMinutes}
          checksSinceCooldown={checksSinceCooldown}
          totalQueued={totalQueued}
          savingConfig={savingConfig}
          clearingQueue={clearingQueue}
          onSaveConfig={onSaveConfig}
          onClearQueue={onClearQueue}
        />
      </CardContent>
    </Card>
  )
}
