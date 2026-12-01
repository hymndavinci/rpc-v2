import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from '@heroui/react'
import {
  ActivityIcon,
  AwardIcon,
  ClockIcon,
  CoinsIcon,
  FastForwardIcon,
  FishIcon,
  GiftIcon,
  LoaderCircleIcon,
  MoonIcon,
  PackageIcon,
  PauseIcon,
  PlayIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SaveIcon,
  ShieldAlertIcon,
  ShoppingBagIcon,
  SparklesIcon,
  SquareIcon,
  SwordsIcon,
  UserIcon,
} from 'lucide-react'

import { getErrorMessage } from '@/api/commands'
import {
  DEFAULT_FISHER_CONFIG,
  DEFAULT_OWO_CONFIG,
  OWO_RARITIES,
  farmingKeys,
  pauseFisher,
  pauseOwo,
  resumeFisher,
  resumeOwo,
  saveFisherConfig,
  saveOwoConfig,
  skipFisherBreak,
  skipOwoBreak,
  startFisher,
  startOwo,
  stopFisher,
  stopOwo,
  triggerFisherAction,
  triggerOwoAction,
  useFarmingChannels,
  useFarmingGuilds,
  useFisherStatus,
  useOwoStatus,
} from '@/api/farming'
import type {
  BreakConfig,
  BreakStatus,
  FarmingChannelOption,
  FarmingGuildOption,
  FarmingRunStatus,
  FisherAction,
  FisherCatchEntry,
  FisherConfig,
  OwoAction,
  OwoCoinSide,
  OwoCommandsConfig,
  OwoConfig,
  OwoEventEntry,
  OwoRarity,
} from '@/api/farming'
import { useSession } from '@/api/session'
import { ErrorState } from '@/components/commands/list-states'
import { PageHeader } from '@/components/commands/page-header'
import { Alert, AlertAction, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { LiveLogPanel } from '@/components/ui/live-log-panel'
import type { LiveLogQuickFilter } from '@/components/ui/live-log-panel'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useDocumentHidden } from '@/hooks/use-document-hidden'
import { cn } from '@/lib/utils'

type FarmingTab = 'fisher' | 'owo'

const FARMING_LOG_FILTERS: LiveLogQuickFilter[] = [
  { id: 'all', label: 'All', match: () => true },
  {
    id: 'captcha',
    label: 'CAPTCHA / Warn',
    match: (line) => /captcha|verifikasi|verify|break|istirahat|cooldown|backoff/i.test(line),
  },
  {
    id: 'errors',
    label: 'Errors',
    match: (line) => /\[!\]|\b(error|fail|failed|gagal)\b/i.test(line),
  },
]

function formatUptime(uptimeSec: number): string {
  const total = Math.max(0, Math.floor(uptimeSec))
  const hours = Math.floor(total / 3600)
  const mins = Math.floor((total % 3600) / 60)
  const secs = total % 60
  if (hours > 0) return `${hours}h ${String(mins).padStart(2, '0')}m`
  if (mins > 0) return `${mins}m ${String(secs).padStart(2, '0')}s`
  return `${secs}s`
}

function formatShortTime(ts: number): string {
  if (!ts) return '--:--:--'
  const d = new Date(ts)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  const ss = String(d.getSeconds()).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

function formatBreakKpi(breakStatus: BreakStatus, status: FarmingRunStatus): {
  value: string
  subtext: string
} {
  if (!breakStatus.enabled) {
    return { value: 'Disabled', subtext: 'Anti-24/7 off' }
  }
  if (breakStatus.onBreak || status === 'BREAK') {
    return {
      value: breakStatus.remainingText || 'Active',
      subtext: breakStatus.reason || 'On scheduled break',
    }
  }
  if (status === 'STOPPED') {
    return { value: 'Ready', subtext: `${breakStatus.breaksTaken} breaks taken` }
  }
  return {
    value: breakStatus.nextBreakText ? `In ${breakStatus.nextBreakText}` : 'Scheduled',
    subtext: `${breakStatus.breaksTaken} breaks taken`,
  }
}

function cloneFisherConfig(cfg: FisherConfig): FisherConfig {
  return {
    ...cfg,
    breakConfig: { ...cfg.breakConfig },
  }
}

function cloneOwoConfig(cfg: OwoConfig): OwoConfig {
  return {
    ...cfg,
    commands: {
      hunt: { ...cfg.commands.hunt },
      battle: { ...cfg.commands.battle },
      owoText: { ...cfg.commands.owoText },
      pray: { ...cfg.commands.pray },
      curse: { ...cfg.commands.curse },
      daily: { ...cfg.commands.daily },
      cookie: { ...cfg.commands.cookie },
      lottery: { ...cfg.commands.lottery },
      sell: { ...cfg.commands.sell, rarities: [...cfg.commands.sell.rarities] },
      sac: { ...cfg.commands.sac, rarities: [...cfg.commands.sac.rarities] },
      coinflip: { ...cfg.commands.coinflip },
      slots: { ...cfg.commands.slots },
    },
    breakConfig: { ...cfg.breakConfig },
  }
}

function StatusBadge({ status }: { status: FarmingRunStatus }) {
  switch (status) {
    case 'RUNNING':
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-600 px-2.5 py-0.5 text-xs font-semibold tracking-wider text-white uppercase">
          <span className="relative flex size-2" aria-hidden="true">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-200 opacity-85" />
            <span className="relative inline-flex size-2 rounded-full bg-white" />
          </span>
          RUNNING
        </span>
      )
    case 'BREAK':
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-sky-600/90 px-2.5 py-0.5 text-xs font-semibold tracking-wider text-white uppercase">
          <MoonIcon aria-hidden="true" className="size-3" />
          BREAK
        </span>
      )
    case 'PAUSED':
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-amber-600/90 px-2.5 py-0.5 text-xs font-semibold tracking-wider text-white uppercase">
          <PauseIcon aria-hidden="true" className="size-3" />
          PAUSED
        </span>
      )
    case 'CAPTCHA_PAUSED':
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-2.5 py-0.5 text-xs font-semibold tracking-wider text-white uppercase">
          <ShieldAlertIcon aria-hidden="true" className="size-3" />
          CAPTCHA_PAUSED
        </span>
      )
    default:
      return <Badge variant="outline">STOPPED</Badge>
  }
}

function TabStatusDot({ status }: { status?: FarmingRunStatus }) {
  if (!status || status === 'STOPPED') return null
  const tone =
    status === 'RUNNING'
      ? 'bg-emerald-500'
      : status === 'BREAK'
        ? 'bg-sky-500'
        : status === 'CAPTCHA_PAUSED'
          ? 'bg-red-500'
          : 'bg-amber-500'
  return <span className={cn('inline-block size-2 rounded-full', tone)} aria-hidden="true" />
}

function KpiCard({
  label,
  value,
  subtext,
}: {
  label: string
  value: string
  subtext?: string
}) {
  return (
    <div className="rounded-lg border border-border/80 bg-default/20 px-3.5 py-2.5">
      <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
        {label}
      </p>
      <p className="mt-1 truncate text-lg font-semibold tabular-nums">{value}</p>
      {subtext ? (
        <p className="mt-0.5 truncate text-xs text-muted-foreground">{subtext}</p>
      ) : null}
    </div>
  )
}

function NumberInput({
  id,
  value,
  onChange,
  min,
  max,
  step = 1,
  disabled,
  className,
}: {
  id?: string
  value: number
  onChange: (next: number) => void
  min?: number
  max?: number
  step?: number
  disabled?: boolean
  className?: string
}) {
  const [focused, setFocused] = useState(false)
  const [raw, setRaw] = useState(String(value))

  const displayed = focused ? raw : String(value)

  return (
    <Input
      id={id}
      type="number"
      min={min}
      max={max}
      step={step}
      disabled={disabled}
      className={className}
      value={displayed}
      onFocus={() => {
        setFocused(true)
        setRaw(String(value))
      }}
      onBlur={() => {
        setFocused(false)
        const parsed = Number(raw)
        if (Number.isFinite(parsed)) {
          let next = parsed
          if (min !== undefined && next < min) next = min
          if (max !== undefined && next > max) next = max
          onChange(next)
        }
      }}
      onChange={(event) => {
        const str = event.target.value
        setRaw(str)
        if (str.trim() === '') return
        const parsed = Number(str)
        if (Number.isFinite(parsed)) {
          onChange(parsed)
        }
      }}
    />
  )
}

function ToggleRow({
  id,
  label,
  description,
  checked,
  onCheckedChange,
  disabled,
}: {
  id: string
  label: string
  description?: string
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  disabled?: boolean
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-md border border-border/60 bg-default/15 px-3 py-2.5">
      <div className="min-w-0 space-y-0.5">
        <Label htmlFor={id} className="text-sm font-medium">
          {label}
        </Label>
        {description ? (
          <p className="text-xs text-muted-foreground">{description}</p>
        ) : null}
      </div>
      <Switch
        id={id}
        checked={checked}
        onCheckedChange={onCheckedChange}
        disabled={disabled}
      />
    </div>
  )
}

function CaptchaWarningBanner({
  botName,
  resuming,
  onResume,
  solving = false,
  regens = 0,
  lastError = null,
}: {
  botName: string
  resuming: boolean
  onResume: () => void
  solving?: boolean
  regens?: number
  lastError?: string | null
}) {
  return (
    <Alert variant="destructive" role="alert" className="flex-wrap gap-y-3 sm:flex-nowrap">
      <ShieldAlertIcon aria-hidden="true" className="size-4" />
      <AlertTitle>
        CAPTCHA Detected — {botName} {solving ? 'Auto-Solving' : 'Paused Automatically'}
      </AlertTitle>
      <AlertDescription>
        {solving ? (
          <>
            The CAPTCHA is being solved automatically — the code is read from the message text, or
            from the image with OCR, then submitted with <code>/verify</code>. {botName} stays
            paused until verification succeeds. If auto-solve fails, solve it manually in Discord
            and click <strong>Resume</strong>.
          </>
        ) : (
          <>
            A CAPTCHA or verification prompt was detected and automation paused safely. Solve the
            verification manually in Discord, then click <strong>Resume</strong> to continue.
          </>
        )}
        {regens > 0 ? (
          <span className="mt-1 block text-xs opacity-80">
            Regenerated {regens} time(s) because the code was unreadable or rejected.
          </span>
        ) : null}
        {lastError ? (
          <span className="mt-1 block text-xs opacity-80">Last error: {lastError}</span>
        ) : null}
      </AlertDescription>
      <AlertAction className="flex w-full justify-end sm:w-auto">
        <Button
          type="button"
          size="sm"
          variant="default"
          disabled={resuming}
          onClick={onResume}
        >
          {resuming ? (
            <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
          ) : (
            <PlayIcon aria-hidden="true" className="size-3.5" />
          )}
          Resume
        </Button>
      </AlertAction>
    </Alert>
  )
}

function TargetChannelCard({
  prefix,
  guildId,
  channelId,
  guilds,
  guildsLoading,
  onRefreshGuilds,
  channels,
  channelsLoading,
  onGuildChange,
  onChannelChange,
}: {
  prefix: string
  guildId: string
  channelId: string
  guilds: FarmingGuildOption[]
  guildsLoading: boolean
  onRefreshGuilds: () => void
  channels: FarmingChannelOption[]
  channelsLoading: boolean
  onGuildChange: (nextGuildId: string) => void
  onChannelChange: (nextChannelId: string) => void
}) {
  const guildMatch = guilds.some((g) => g.id === guildId)
  const channelMatch = channels.some((c) => c.id === channelId)

  return (
    <Card>
      <CardHeader>
        <CardTitle>Target Channel</CardTitle>
        <CardDescription>
          Pick a server and text channel or enter a channel ID directly.
        </CardDescription>
        <CardAction>
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={guildsLoading}
            onClick={onRefreshGuilds}
          >
            <RefreshCwIcon
              aria-hidden="true"
              className={cn('size-3.5', guildsLoading && 'animate-spin')}
            />
            Refresh
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="grid grid-cols-1 gap-3 md:grid-cols-3">
        <div className="space-y-1.5">
          <Label htmlFor={`${prefix}-guild`}>Server (Guild)</Label>
          <Select
            value={guildMatch ? guildId : ''}
            onValueChange={(next) => onGuildChange(next)}
            disabled={guildsLoading}
          >
            <SelectTrigger id={`${prefix}-guild`}>
              <SelectValue
                placeholder={guildsLoading ? 'Loading servers…' : 'Select a server'}
              />
            </SelectTrigger>
            <SelectContent>
              {guilds.map((g) => (
                <SelectItem key={g.id} value={g.id}>
                  {g.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`${prefix}-channel`}>Text Channel</Label>
          <Select
            value={channelMatch ? channelId : ''}
            onValueChange={(next) => onChannelChange(next)}
            disabled={!guildId || channelsLoading || channels.length === 0}
          >
            <SelectTrigger id={`${prefix}-channel`}>
              <SelectValue
                placeholder={
                  !guildId
                    ? 'Pick a server first'
                    : channelsLoading
                      ? 'Loading channels…'
                      : channels.length === 0
                        ? 'No text channels'
                        : 'Select a channel'
                }
              />
            </SelectTrigger>
            <SelectContent>
              {channels.map((ch) => (
                <SelectItem key={ch.id} value={ch.id}>
                  #{ch.name}
                  {ch.parentName ? ` (${ch.parentName})` : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-1.5">
          <Label htmlFor={`${prefix}-channel-id`}>Channel ID (Manual)</Label>
          <Input
            id={`${prefix}-channel-id`}
            value={channelId}
            onChange={(event) => onChannelChange(event.target.value)}
            placeholder="e.g. 123456789012345678"
            className="font-mono text-xs"
          />
        </div>
      </CardContent>
    </Card>
  )
}

function BreakConfigCard({
  prefix,
  value,
  onChange,
}: {
  prefix: string
  value: BreakConfig
  onChange: (next: BreakConfig) => void
}) {
  const update = <K extends keyof BreakConfig>(key: K, fieldVal: BreakConfig[K]) => {
    onChange({ ...value, [key]: fieldVal })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ClockIcon aria-hidden="true" className="size-4 text-muted-foreground" />
          Anti-24/7 Breaks &amp; Quiet Hours
        </CardTitle>
        <CardDescription>
          Randomized work/rest intervals, periodic long breaks, and daily quiet hours with jitter.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <ToggleRow
          id={`${prefix}-break-enabled`}
          label="Enable Anti-24/7 Scheduler"
          description="Automatically pause for short/long breaks and daily quiet hours."
          checked={value.enabled}
          onCheckedChange={(checked) => update('enabled', checked)}
        />

        <div
          className={cn(
            'grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4',
            !value.enabled && 'opacity-60',
          )}
        >
          <div className="space-y-1.5">
            <Label htmlFor={`${prefix}-work-min`}>Work Min (min)</Label>
            <NumberInput
              id={`${prefix}-work-min`}
              min={1}
              max={1440}
              value={value.workMin}
              disabled={!value.enabled}
              onChange={(n) => update('workMin', n)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${prefix}-work-max`}>Work Max (min)</Label>
            <NumberInput
              id={`${prefix}-work-max`}
              min={1}
              max={1440}
              value={value.workMax}
              disabled={!value.enabled}
              onChange={(n) => update('workMax', n)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${prefix}-rest-min`}>Short Rest Min (min)</Label>
            <NumberInput
              id={`${prefix}-rest-min`}
              min={1}
              max={720}
              value={value.restMin}
              disabled={!value.enabled}
              onChange={(n) => update('restMin', n)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${prefix}-rest-max`}>Short Rest Max (min)</Label>
            <NumberInput
              id={`${prefix}-rest-max`}
              min={1}
              max={720}
              value={value.restMax}
              disabled={!value.enabled}
              onChange={(n) => update('restMax', n)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={`${prefix}-long-every`}>Long Break Every (N)</Label>
            <NumberInput
              id={`${prefix}-long-every`}
              min={0}
              max={100}
              value={value.longBreakEvery}
              disabled={!value.enabled}
              onChange={(n) => update('longBreakEvery', n)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${prefix}-long-min`}>Long Rest Min (min)</Label>
            <NumberInput
              id={`${prefix}-long-min`}
              min={1}
              max={720}
              value={value.longRestMin}
              disabled={!value.enabled}
              onChange={(n) => update('longRestMin', n)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${prefix}-long-max`}>Long Rest Max (min)</Label>
            <NumberInput
              id={`${prefix}-long-max`}
              min={1}
              max={720}
              value={value.longRestMax}
              disabled={!value.enabled}
              onChange={(n) => update('longRestMax', n)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${prefix}-quiet-jitter`}>Quiet Jitter (±min)</Label>
            <NumberInput
              id={`${prefix}-quiet-jitter`}
              min={0}
              max={180}
              value={value.quietJitterMin}
              disabled={!value.enabled}
              onChange={(n) => update('quietJitterMin', n)}
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor={`${prefix}-quiet-start`}>Quiet Start (HH:MM)</Label>
            <Input
              id={`${prefix}-quiet-start`}
              value={value.quietStart}
              disabled={!value.enabled}
              placeholder="23:30 (blank = off)"
              onChange={(e) => update('quietStart', e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor={`${prefix}-quiet-end`}>Quiet End (HH:MM)</Label>
            <Input
              id={`${prefix}-quiet-end`}
              value={value.quietEnd}
              disabled={!value.enabled}
              placeholder="06:30 (blank = off)"
              onChange={(e) => update('quietEnd', e.target.value)}
            />
          </div>
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor={`${prefix}-timezone`}>Timezone</Label>
            <Input
              id={`${prefix}-timezone`}
              value={value.timezone}
              disabled={!value.enabled}
              placeholder="+7 / Asia/Jakarta"
              onChange={(e) => update('timezone', e.target.value)}
            />
          </div>
        </div>
      </CardContent>
    </Card>
  )
}

function RecentCatchesPanel({ catches }: { catches: FisherCatchEntry[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Recent Catches</CardTitle>
        <CardDescription>Latest {catches.length} recorded Virtual Fisher catches.</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="h-80 space-y-2 overflow-y-auto rounded-md border bg-default/30 p-3">
          {catches.length === 0 ? (
            <p className="text-xs text-muted-foreground">No catches recorded yet.</p>
          ) : (
            catches.map((entry, idx) => (
              <div
                key={`${entry.at}-${idx}`}
                className="rounded-md border border-border/60 bg-background/60 px-2.5 py-2 text-xs"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium text-foreground">{entry.summary}</span>
                  <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                    {formatShortTime(entry.at)}
                  </span>
                </div>
                {entry.items.length > 3 ? (
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    +{entry.items.length - 3} more item{entry.items.length - 3 === 1 ? '' : 's'}
                  </p>
                ) : null}
              </div>
            ))
          )}
        </div>
      </CardContent>
    </Card>
  )
}

function RecentOwoEventsPanel({ events }: { events: OwoEventEntry[] }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Recent Events</CardTitle>
        <CardDescription>Latest {events.length} OwO Bot milestones and alerts.</CardDescription>
      </CardHeader>
      <CardContent>
        <div className="h-80 space-y-2 overflow-y-auto rounded-md border bg-default/30 p-3">
          {events.length === 0 ? (
            <p className="text-xs text-muted-foreground">No events recorded yet.</p>
          ) : (
            events.map((entry, idx) => {
              const badgeVariant =
                entry.type === 'captcha' || entry.type === 'gamble_stop'
                  ? 'destructive'
                  : entry.type === 'gamble_win' || entry.type === 'cash'
                    ? 'default'
                    : 'secondary'
              return (
                <div
                  key={`${entry.at}-${idx}`}
                  className="rounded-md border border-border/60 bg-background/60 px-2.5 py-2 text-xs"
                >
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant={badgeVariant} className="uppercase">
                      {entry.type.replace(/_/g, ' ')}
                    </Badge>
                    <span className="shrink-0 font-mono text-[11px] text-muted-foreground">
                      {formatShortTime(entry.at)}
                    </span>
                  </div>
                  <p className="mt-1.5 break-words text-foreground/90">{entry.message}</p>
                </div>
              )
            })
          )}
        </div>
      </CardContent>
    </Card>
  )
}

function RarityPicker({
  selected,
  onChange,
}: {
  selected: OwoRarity[]
  onChange: (next: OwoRarity[]) => void
}) {
  const toggle = (rarity: OwoRarity) => {
    if (selected.includes(rarity)) {
      onChange(selected.filter((r) => r !== rarity))
    } else {
      onChange([...selected, rarity])
    }
  }

  return (
    <div className="flex flex-wrap gap-1.5">
      {OWO_RARITIES.map((rarity) => {
        const active = selected.includes(rarity)
        return (
          <button
            key={rarity}
            type="button"
            onClick={() => toggle(rarity)}
            aria-pressed={active}
            className={cn(
              'rounded-md border px-2 py-0.5 text-xs capitalize transition-colors',
              active
                ? 'border-primary/50 bg-primary/15 font-medium text-foreground'
                : 'border-border bg-transparent text-muted-foreground hover:bg-default/50 hover:text-foreground',
            )}
          >
            {rarity}
          </button>
        )
      })}
    </div>
  )
}

function FisherTabSection({
  accountIndex,
  accountScope,
  hidden,
  guilds,
  guildsLoading,
  onRefreshGuilds,
}: {
  accountIndex: number | null
  accountScope: string
  hidden: boolean
  guilds: FarmingGuildOption[]
  guildsLoading: boolean
  onRefreshGuilds: () => void
}) {
  const queryClient = useQueryClient()
  const statusQuery = useFisherStatus(hidden, accountIndex)

  const [draft, setDraft] = useState<{ scope: string; values: FisherConfig } | null>(null)
  const serverConfig = statusQuery.data?.config ?? DEFAULT_FISHER_CONFIG
  const hasDraft = draft !== null && draft.scope === accountScope
  const form = hasDraft ? draft.values : serverConfig
  const isDirty = useMemo(
    () => JSON.stringify(form) !== JSON.stringify(serverConfig),
    [form, serverConfig],
  )

  const channelsQuery = useFarmingChannels(accountIndex, form.guildId)

  const updateForm = (updater: (prev: FisherConfig) => FisherConfig) => {
    setDraft((prev) => {
      const base =
        prev && prev.scope === accountScope
          ? prev.values
          : cloneFisherConfig(serverConfig)
      return { scope: accountScope, values: updater(base) }
    })
  }

  const invalidate = (targetAccount: number | null = accountIndex) =>
    queryClient.invalidateQueries({ queryKey: farmingKeys.fisherStatus(targetAccount) })

  const saveMutation = useMutation({
    mutationFn: saveFisherConfig,
    onMutate: () => ({ targetAccount: accountIndex, targetScope: accountScope }),
    onSuccess: async (_res, _vars, ctx) => {
      const targetScope = ctx?.targetScope ?? accountScope
      setDraft((prev) => (prev && prev.scope === targetScope ? null : prev))
      await invalidate(ctx?.targetAccount ?? accountIndex)
      toast.success('Virtual Fisher configuration saved')
    },
    onError: (err) =>
      toast.danger(getErrorMessage(err, 'Could not save Virtual Fisher configuration.')),
  })

  const startMutation = useMutation({
    mutationFn: startFisher,
    onSuccess: async () => {
      await invalidate()
      toast.success('Virtual Fisher started')
    },
    onError: (err) => toast.danger(getErrorMessage(err, 'Could not start Virtual Fisher.')),
  })

  const stopMutation = useMutation({
    mutationFn: stopFisher,
    onSuccess: async () => {
      await invalidate()
      toast.success('Virtual Fisher stopped')
    },
    onError: (err) => toast.danger(getErrorMessage(err, 'Could not stop Virtual Fisher.')),
  })

  const pauseMutation = useMutation({
    mutationFn: pauseFisher,
    onSuccess: async () => {
      await invalidate()
      toast.success('Virtual Fisher paused')
    },
    onError: (err) => toast.danger(getErrorMessage(err, 'Could not pause Virtual Fisher.')),
  })

  const resumeMutation = useMutation({
    mutationFn: resumeFisher,
    onSuccess: async () => {
      await invalidate()
      toast.success('Virtual Fisher resumed')
    },
    onError: (err) => toast.danger(getErrorMessage(err, 'Could not resume Virtual Fisher.')),
  })

  const skipBreakMutation = useMutation({
    mutationFn: skipFisherBreak,
    onSuccess: async () => {
      await invalidate()
      toast.success('Break skipped — resuming fishing')
    },
    onError: (err) => toast.danger(getErrorMessage(err, 'Could not skip break.')),
  })

  const actionMutation = useMutation({
    mutationFn: triggerFisherAction,
    onSuccess: async (_res, action) => {
      await invalidate()
      toast.success(`Triggered Fisher action: ${action.replace(/_/g, ' ')}`)
    },
    onError: (err) => toast.danger(getErrorMessage(err, 'Could not run Fisher action.')),
  })

  if (statusQuery.isPending) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-32 w-full rounded-lg" />
        <Skeleton className="h-64 w-full rounded-lg" />
      </div>
    )
  }

  if (statusQuery.isError || !statusQuery.data) {
    return (
      <ErrorState
        error={statusQuery.error}
        onRetry={() => void statusQuery.refetch()}
      />
    )
  }

  const { runtime } = statusQuery.data
  const breakKpi = formatBreakKpi(runtime.breakStatus, runtime.status)
  const controlBusy =
    startMutation.isPending ||
    stopMutation.isPending ||
    pauseMutation.isPending ||
    resumeMutation.isPending ||
    skipBreakMutation.isPending

  const handleSave = (event: FormEvent) => {
    event.preventDefault()
    saveMutation.mutate({
      ...form,
      guildId: form.guildId.trim(),
      channelId: form.channelId.trim(),
      bait: form.bait.trim(),
      ocrApiKey: form.ocrApiKey.trim(),
      breakConfig: {
        ...form.breakConfig,
        quietStart: form.breakConfig.quietStart.trim(),
        quietEnd: form.breakConfig.quietEnd.trim(),
        timezone: form.breakConfig.timezone.trim(),
      },
    })
  }

  const fisherQuickActions: { id: FisherAction; label: string; icon: typeof CoinsIcon }[] = [
    { id: 'sell', label: 'Sell All', icon: CoinsIcon },
    { id: 'daily', label: 'Claim Daily', icon: GiftIcon },
    { id: 'profile', label: 'Update Profile', icon: UserIcon },
    { id: 'more_fish', label: 'Buy Fish Boost', icon: FishIcon },
    { id: 'more_treasures', label: 'Buy Treasure Boost', icon: SparklesIcon },
  ]

  return (
    <div className="space-y-4">
      {runtime.status === 'CAPTCHA_PAUSED' ? (
        <CaptchaWarningBanner
          botName="Virtual Fisher"
          resuming={resumeMutation.isPending}
          onResume={() => resumeMutation.mutate()}
          solving={runtime.captchaSolving}
          regens={runtime.captchaRegens}
          lastError={runtime.captchaLastError}
        />
      ) : null}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2.5">
            <CardTitle>Virtual Fisher Controls</CardTitle>
            <StatusBadge status={runtime.status} />
          </div>
          <CardDescription>
            Slash command automation with Fish Again button clicking and anti-24/7 scheduling.
          </CardDescription>
          <CardAction>
            <div className="flex flex-wrap items-center gap-2">
              {runtime.status === 'STOPPED' ? (
                <Button
                  type="button"
                  size="sm"
                  disabled={controlBusy}
                  onClick={() =>
                    startMutation.mutate({
                      guildId: form.guildId.trim() || undefined,
                      channelId: form.channelId.trim() || undefined,
                    })
                  }
                >
                  {startMutation.isPending ? (
                    <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
                  ) : (
                    <PlayIcon aria-hidden="true" className="size-3.5" />
                  )}
                  Start
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={controlBusy}
                  onClick={() => stopMutation.mutate()}
                >
                  {stopMutation.isPending ? (
                    <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
                  ) : (
                    <SquareIcon aria-hidden="true" className="size-3.5" />
                  )}
                  Stop
                </Button>
              )}

              {runtime.status === 'RUNNING' || runtime.status === 'BREAK' ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={controlBusy}
                  onClick={() => pauseMutation.mutate()}
                >
                  {pauseMutation.isPending ? (
                    <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
                  ) : (
                    <PauseIcon aria-hidden="true" className="size-3.5" />
                  )}
                  Pause
                </Button>
              ) : null}

              {runtime.status === 'PAUSED' || runtime.status === 'CAPTCHA_PAUSED' ? (
                <Button
                  type="button"
                  size="sm"
                  variant="default"
                  disabled={controlBusy}
                  onClick={() => resumeMutation.mutate()}
                >
                  {resumeMutation.isPending ? (
                    <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
                  ) : (
                    <PlayIcon aria-hidden="true" className="size-3.5" />
                  )}
                  Resume
                </Button>
              ) : null}

              {runtime.onBreak ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={controlBusy}
                  onClick={() => skipBreakMutation.mutate()}
                >
                  {skipBreakMutation.isPending ? (
                    <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
                  ) : (
                    <FastForwardIcon aria-hidden="true" className="size-3.5" />
                  )}
                  Skip Break
                </Button>
              ) : null}
            </div>
          </CardAction>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <KpiCard
              label="State"
              value={runtime.status}
              subtext={runtime.uptimeSec > 0 ? `Uptime ${formatUptime(runtime.uptimeSec)}` : 'Idle'}
            />
            <KpiCard
              label="Fish Caught"
              value={runtime.fishCount.toLocaleString()}
              subtext={runtime.level !== null ? `Level ${runtime.level}` : 'Session total'}
            />
            <KpiCard
              label="Catch / Hr"
              value={runtime.catchPerHour.toLocaleString()}
              subtext="Average rate"
            />
            <KpiCard
              label="Streak"
              value={runtime.streak.toLocaleString()}
              subtext={runtime.lastCatchAt ? `Last ${formatShortTime(runtime.lastCatchAt)}` : '—'}
            />
            <KpiCard
              label="Balance"
              value={runtime.balance || '—'}
              subtext="From /profile"
            />
            <KpiCard
              label={runtime.onBreak ? 'Break Left' : 'Next Break'}
              value={breakKpi.value}
              subtext={breakKpi.subtext}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Quick Actions</CardTitle>
          <CardDescription>Trigger one-off Virtual Fisher slash commands immediately.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {fisherQuickActions.map(({ id, label, icon: Icon }) => (
            <Button
              key={id}
              type="button"
              size="sm"
              variant="outline"
              disabled={actionMutation.isPending || runtime.status === 'CAPTCHA_PAUSED'}
              onClick={() => actionMutation.mutate(id)}
            >
              {actionMutation.isPending && actionMutation.variables === id ? (
                <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
              ) : (
                <Icon aria-hidden="true" className="size-3.5" />
              )}
              {label}
            </Button>
          ))}
        </CardContent>
      </Card>

      <form onSubmit={handleSave} className="space-y-4">
        <TargetChannelCard
          prefix="fisher"
          guildId={form.guildId}
          channelId={form.channelId}
          guilds={guilds}
          guildsLoading={guildsLoading}
          onRefreshGuilds={onRefreshGuilds}
          channels={channelsQuery.data ?? []}
          channelsLoading={channelsQuery.isFetching}
          onGuildChange={(nextGuildId) =>
            updateForm((prev) => ({
              ...prev,
              guildId: nextGuildId,
              channelId: prev.guildId === nextGuildId ? prev.channelId : '',
            }))
          }
          onChannelChange={(nextChannelId) =>
            updateForm((prev) => ({ ...prev, channelId: nextChannelId }))
          }
        />

        <Card>
          <CardHeader>
            <CardTitle>Virtual Fisher Settings</CardTitle>
            <CardDescription>
              Configure cast cooldown, boosts, bait auto-buy, and auxiliary automation tasks.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="fisher-cooldown">Cooldown (sec)</Label>
                <NumberInput
                  id="fisher-cooldown"
                  min={2.2}
                  max={30}
                  step={0.1}
                  value={form.cooldownSec}
                  onChange={(n) => updateForm((prev) => ({ ...prev, cooldownSec: n }))}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="fisher-boost-length">Boost Duration</Label>
                <Select
                  value={String(form.boostsLength)}
                  onValueChange={(val) =>
                    updateForm((prev) => ({
                      ...prev,
                      boostsLength: val === '20' ? 20 : 5,
                    }))
                  }
                >
                  <SelectTrigger id="fisher-boost-length">
                    <SelectValue placeholder="Boost length" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="5">5 minutes</SelectItem>
                    <SelectItem value="20">20 minutes</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="fisher-bait">Bait Name</Label>
                <Input
                  id="fisher-bait"
                  value={form.bait}
                  placeholder="e.g. Worms, Leeches, Fish"
                  onChange={(e) => updateForm((prev) => ({ ...prev, bait: e.target.value }))}
                />
              </div>
            </div>

            <Separator />

            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <ToggleRow
                id="fisher-auto-start"
                label="Auto Start"
                description="Start automatically on login."
                checked={form.autoStart}
                onCheckedChange={(checked) => updateForm((p) => ({ ...p, autoStart: checked }))}
              />
              <ToggleRow
                id="fisher-auto-sell"
                label="Auto Sell"
                description="Periodically run /sell all."
                checked={form.autoSell}
                onCheckedChange={(checked) => updateForm((p) => ({ ...p, autoSell: checked }))}
              />
              <ToggleRow
                id="fisher-auto-daily"
                label="Auto Daily"
                description="Claim /daily every 24h."
                checked={form.autoDaily}
                onCheckedChange={(checked) => updateForm((p) => ({ ...p, autoDaily: checked }))}
              />
              <ToggleRow
                id="fisher-more-fish"
                label="More Fish Boost"
                description="Auto-buy fish boost when expired."
                checked={form.moreFish}
                onCheckedChange={(checked) => updateForm((p) => ({ ...p, moreFish: checked }))}
              />
              <ToggleRow
                id="fisher-more-treasures"
                label="More Treasures Boost"
                description="Auto-buy treasure boost when expired."
                checked={form.moreTreasures}
                onCheckedChange={(checked) => updateForm((p) => ({ ...p, moreTreasures: checked }))}
              />
              <ToggleRow
                id="fisher-auto-buy-baits"
                label="Auto Buy Baits"
                description="Restock configured bait periodically."
                checked={form.autoBuyBaits}
                onCheckedChange={(checked) => updateForm((p) => ({ ...p, autoBuyBaits: checked }))}
              />
              <ToggleRow
                id="fisher-auto-profile"
                label="Auto Update Profile"
                description="Periodically run /profile for balance & level."
                checked={form.autoUpdateInventory}
                onCheckedChange={(checked) =>
                  updateForm((p) => ({ ...p, autoUpdateInventory: checked }))
                }
              />
              <ToggleRow
                id="fisher-captcha-auto-solve"
                label="Auto Solve CAPTCHA"
                description="Submit /verify automatically from message text or image OCR."
                checked={form.captchaAutoSolve}
                onCheckedChange={(checked) =>
                  updateForm((p) => ({ ...p, captchaAutoSolve: checked }))
                }
              />
            </div>

            {form.captchaAutoSolve ? (
              <div className="space-y-1.5">
                <Label htmlFor="fisher-ocr-key">OCR.space API Key</Label>
                <Input
                  id="fisher-ocr-key"
                  type="password"
                  autoComplete="off"
                  value={form.ocrApiKey}
                  placeholder="K1234567890123456789"
                  onChange={(e) => updateForm((p) => ({ ...p, ocrApiKey: e.target.value }))}
                />
                <p className="text-xs text-muted-foreground">
                  Text captchas with an embedded code are answered automatically, without a key. The
                  free OCR.space key is only needed for image captchas; env fallback{' '}
                  <code>OCR_API_KEY</code>. If OCR fails, fishing stays paused for manual
                  verification.
                </p>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <BreakConfigCard
          prefix="fisher"
          value={form.breakConfig}
          onChange={(nextBreak) => updateForm((p) => ({ ...p, breakConfig: nextBreak }))}
        />

        <div className="flex flex-wrap items-center justify-end gap-2">
          {isDirty ? (
            <Button
              type="button"
              variant="outline"
              disabled={saveMutation.isPending}
              onClick={() => setDraft(null)}
            >
              <RotateCcwIcon aria-hidden="true" className="size-3.5" />
              Discard Changes
            </Button>
          ) : null}
          <Button type="submit" disabled={saveMutation.isPending}>
            {saveMutation.isPending ? (
              <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
            ) : (
              <SaveIcon aria-hidden="true" className="size-3.5" />
            )}
            Save Config
          </Button>
        </div>
      </form>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <LiveLogPanel
            title="Virtual Fisher Logs"
            description="Live automation activity ring buffer."
            logs={runtime.logs}
            emptyMessage="No Virtual Fisher log entries yet."
            downloadFilename="virtual-fisher.log"
            quickFilters={FARMING_LOG_FILTERS}
          />
        </div>
        <div className="lg:col-span-4">
          <RecentCatchesPanel catches={runtime.recentCatches} />
        </div>
      </div>
    </div>
  )
}

function OwoTabSection({
  accountIndex,
  accountScope,
  hidden,
  guilds,
  guildsLoading,
  onRefreshGuilds,
}: {
  accountIndex: number | null
  accountScope: string
  hidden: boolean
  guilds: FarmingGuildOption[]
  guildsLoading: boolean
  onRefreshGuilds: () => void
}) {
  const queryClient = useQueryClient()
  const statusQuery = useOwoStatus(hidden, accountIndex)

  const [draft, setDraft] = useState<{ scope: string; values: OwoConfig } | null>(null)
  const serverConfig = statusQuery.data?.config ?? DEFAULT_OWO_CONFIG
  const hasDraft = draft !== null && draft.scope === accountScope
  const form = hasDraft ? draft.values : serverConfig
  const isDirty = useMemo(
    () => JSON.stringify(form) !== JSON.stringify(serverConfig),
    [form, serverConfig],
  )

  const channelsQuery = useFarmingChannels(accountIndex, form.guildId)

  const updateForm = (updater: (prev: OwoConfig) => OwoConfig) => {
    setDraft((prev) => {
      const base =
        prev && prev.scope === accountScope ? prev.values : cloneOwoConfig(serverConfig)
      return { scope: accountScope, values: updater(base) }
    })
  }

  const updateCommand = <K extends keyof OwoCommandsConfig>(
    key: K,
    patch: Partial<OwoCommandsConfig[K]>,
  ) => {
    updateForm((prev) => ({
      ...prev,
      commands: {
        ...prev.commands,
        [key]: { ...prev.commands[key], ...patch },
      },
    }))
  }

  const invalidate = (targetAccount: number | null = accountIndex) =>
    queryClient.invalidateQueries({ queryKey: farmingKeys.owoStatus(targetAccount) })

  const saveMutation = useMutation({
    mutationFn: saveOwoConfig,
    onMutate: () => ({ targetAccount: accountIndex, targetScope: accountScope }),
    onSuccess: async (_res, _vars, ctx) => {
      const targetScope = ctx?.targetScope ?? accountScope
      setDraft((prev) => (prev && prev.scope === targetScope ? null : prev))
      await invalidate(ctx?.targetAccount ?? accountIndex)
      toast.success('OwO Bot configuration saved')
    },
    onError: (err) => toast.danger(getErrorMessage(err, 'Could not save OwO Bot configuration.')),
  })

  const startMutation = useMutation({
    mutationFn: startOwo,
    onSuccess: async () => {
      await invalidate()
      toast.success('OwO Bot started')
    },
    onError: (err) => toast.danger(getErrorMessage(err, 'Could not start OwO Bot.')),
  })

  const stopMutation = useMutation({
    mutationFn: stopOwo,
    onSuccess: async () => {
      await invalidate()
      toast.success('OwO Bot stopped')
    },
    onError: (err) => toast.danger(getErrorMessage(err, 'Could not stop OwO Bot.')),
  })

  const pauseMutation = useMutation({
    mutationFn: pauseOwo,
    onSuccess: async () => {
      await invalidate()
      toast.success('OwO Bot paused')
    },
    onError: (err) => toast.danger(getErrorMessage(err, 'Could not pause OwO Bot.')),
  })

  const resumeMutation = useMutation({
    mutationFn: resumeOwo,
    onSuccess: async () => {
      await invalidate()
      toast.success('OwO Bot resumed')
    },
    onError: (err) => toast.danger(getErrorMessage(err, 'Could not resume OwO Bot.')),
  })

  const skipBreakMutation = useMutation({
    mutationFn: skipOwoBreak,
    onSuccess: async () => {
      await invalidate()
      toast.success('Break skipped — resuming OwO farming')
    },
    onError: (err) => toast.danger(getErrorMessage(err, 'Could not skip break.')),
  })

  const actionMutation = useMutation({
    mutationFn: triggerOwoAction,
    onSuccess: async (_res, action) => {
      await invalidate()
      toast.success(`Sent OwO command: ${action}`)
    },
    onError: (err) => toast.danger(getErrorMessage(err, 'Could not trigger OwO command.')),
  })

  if (statusQuery.isPending) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-32 w-full rounded-lg" />
        <Skeleton className="h-64 w-full rounded-lg" />
      </div>
    )
  }

  if (statusQuery.isError || !statusQuery.data) {
    return (
      <ErrorState
        error={statusQuery.error}
        onRetry={() => void statusQuery.refetch()}
      />
    )
  }

  const { runtime } = statusQuery.data
  const breakKpi = formatBreakKpi(runtime.breakStatus, runtime.status)
  const controlBusy =
    startMutation.isPending ||
    stopMutation.isPending ||
    pauseMutation.isPending ||
    resumeMutation.isPending ||
    skipBreakMutation.isPending

  const handleSave = (event: FormEvent) => {
    event.preventDefault()
    saveMutation.mutate({
      ...form,
      guildId: form.guildId.trim(),
      channelId: form.channelId.trim(),
      prefix: form.prefix || 'owo ',
      commands: {
        ...form.commands,
        pray: { ...form.commands.pray, targetUserId: form.commands.pray.targetUserId.trim() },
        curse: { ...form.commands.curse, targetUserId: form.commands.curse.targetUserId.trim() },
        cookie: {
          ...form.commands.cookie,
          targetUserId: form.commands.cookie.targetUserId.trim(),
        },
      },
      breakConfig: {
        ...form.breakConfig,
        quietStart: form.breakConfig.quietStart.trim(),
        quietEnd: form.breakConfig.quietEnd.trim(),
        timezone: form.breakConfig.timezone.trim(),
      },
    })
  }

  const owoQuickActions: { id: OwoAction; label: string; icon: typeof SwordsIcon }[] = [
    { id: 'hunt', label: 'Hunt', icon: ActivityIcon },
    { id: 'battle', label: 'Battle', icon: SwordsIcon },
    { id: 'daily', label: 'Daily', icon: GiftIcon },
    { id: 'cash', label: 'Check Cash', icon: CoinsIcon },
    { id: 'zoo', label: 'Zoo', icon: AwardIcon },
    { id: 'inv', label: 'Inventory', icon: PackageIcon },
    { id: 'sell', label: 'Sell', icon: ShoppingBagIcon },
  ]

  const cmds = form.commands

  return (
    <div className="space-y-4">
      {runtime.status === 'CAPTCHA_PAUSED' ? (
        <CaptchaWarningBanner
          botName="OwO Bot"
          resuming={resumeMutation.isPending}
          onResume={() => resumeMutation.mutate()}
        />
      ) : null}

      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center gap-2.5">
            <CardTitle>OwO Bot Controls</CardTitle>
            <StatusBadge status={runtime.status} />
          </div>
          <CardDescription>
            Human-paced command scheduler with DM/channel CAPTCHA detection and anti-24/7 breaks.
          </CardDescription>
          <CardAction>
            <div className="flex flex-wrap items-center gap-2">
              {runtime.status === 'STOPPED' ? (
                <Button
                  type="button"
                  size="sm"
                  disabled={controlBusy}
                  onClick={() =>
                    startMutation.mutate({
                      guildId: form.guildId.trim() || undefined,
                      channelId: form.channelId.trim() || undefined,
                    })
                  }
                >
                  {startMutation.isPending ? (
                    <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
                  ) : (
                    <PlayIcon aria-hidden="true" className="size-3.5" />
                  )}
                  Start
                </Button>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={controlBusy}
                  onClick={() => stopMutation.mutate()}
                >
                  {stopMutation.isPending ? (
                    <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
                  ) : (
                    <SquareIcon aria-hidden="true" className="size-3.5" />
                  )}
                  Stop
                </Button>
              )}

              {runtime.status === 'RUNNING' || runtime.status === 'BREAK' ? (
                <Button
                  type="button"
                  size="sm"
                  variant="secondary"
                  disabled={controlBusy}
                  onClick={() => pauseMutation.mutate()}
                >
                  {pauseMutation.isPending ? (
                    <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
                  ) : (
                    <PauseIcon aria-hidden="true" className="size-3.5" />
                  )}
                  Pause
                </Button>
              ) : null}

              {runtime.status === 'PAUSED' || runtime.status === 'CAPTCHA_PAUSED' ? (
                <Button
                  type="button"
                  size="sm"
                  variant="default"
                  disabled={controlBusy}
                  onClick={() => resumeMutation.mutate()}
                >
                  {resumeMutation.isPending ? (
                    <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
                  ) : (
                    <PlayIcon aria-hidden="true" className="size-3.5" />
                  )}
                  Resume
                </Button>
              ) : null}

              {runtime.onBreak ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={controlBusy}
                  onClick={() => skipBreakMutation.mutate()}
                >
                  {skipBreakMutation.isPending ? (
                    <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
                  ) : (
                    <FastForwardIcon aria-hidden="true" className="size-3.5" />
                  )}
                  Skip Break
                </Button>
              ) : null}
            </div>
          </CardAction>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
            <KpiCard
              label="State"
              value={runtime.status}
              subtext={runtime.uptimeSec > 0 ? `Uptime ${formatUptime(runtime.uptimeSec)}` : 'Idle'}
            />
            <KpiCard
              label="Commands Sent"
              value={runtime.commandsSent.toLocaleString()}
              subtext="Session total"
            />
            <KpiCard
              label="Hunts / Battles"
              value={`${runtime.hunts.toLocaleString()} / ${runtime.battles.toLocaleString()}`}
              subtext="Hunt & battle count"
            />
            <KpiCard
              label="OwO Text"
              value={runtime.owos.toLocaleString()}
              subtext="owo / uwu messages"
            />
            <KpiCard
              label="Cowoncy"
              value={runtime.cowoncy !== null ? runtime.cowoncy.toLocaleString() : '—'}
              subtext={
                runtime.netGamble !== 0
                  ? `Gamble net: ${runtime.netGamble > 0 ? '+' : ''}${runtime.netGamble.toLocaleString()}`
                  : 'Run Check Cash'
              }
            />
            <KpiCard
              label={runtime.onBreak ? 'Break Left' : 'Next Break'}
              value={breakKpi.value}
              subtext={breakKpi.subtext}
            />
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Quick Actions</CardTitle>
          <CardDescription>Send a one-off OwO command to the configured channel.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-wrap gap-2">
          {owoQuickActions.map(({ id, label, icon: Icon }) => (
            <Button
              key={id}
              type="button"
              size="sm"
              variant="outline"
              disabled={actionMutation.isPending || runtime.status === 'CAPTCHA_PAUSED'}
              onClick={() => actionMutation.mutate(id)}
            >
              {actionMutation.isPending && actionMutation.variables === id ? (
                <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
              ) : (
                <Icon aria-hidden="true" className="size-3.5" />
              )}
              {label}
            </Button>
          ))}
        </CardContent>
      </Card>

      <form onSubmit={handleSave} className="space-y-4">
        <TargetChannelCard
          prefix="owo"
          guildId={form.guildId}
          channelId={form.channelId}
          guilds={guilds}
          guildsLoading={guildsLoading}
          onRefreshGuilds={onRefreshGuilds}
          channels={channelsQuery.data ?? []}
          channelsLoading={channelsQuery.isFetching}
          onGuildChange={(nextGuildId) =>
            updateForm((prev) => ({
              ...prev,
              guildId: nextGuildId,
              channelId: prev.guildId === nextGuildId ? prev.channelId : '',
            }))
          }
          onChannelChange={(nextChannelId) =>
            updateForm((prev) => ({ ...prev, channelId: nextChannelId }))
          }
        />

        <Card>
          <CardHeader>
            <CardTitle>General OwO Settings</CardTitle>
            <CardDescription>Command prefix, shorthand format, and auto-start behavior.</CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="owo-prefix">Command Prefix</Label>
              <Input
                id="owo-prefix"
                value={form.prefix}
                placeholder="owo "
                onChange={(e) => updateForm((p) => ({ ...p, prefix: e.target.value }))}
              />
            </div>
            <ToggleRow
              id="owo-short-form"
              label="Short Form"
              description="Use h / b instead of hunt / battle."
              checked={form.shortForm}
              onCheckedChange={(checked) => updateForm((p) => ({ ...p, shortForm: checked }))}
            />
            <ToggleRow
              id="owo-auto-start"
              label="Auto Start"
              description="Start automatically when account logs in."
              checked={form.autoStart}
              onCheckedChange={(checked) => updateForm((p) => ({ ...p, autoStart: checked }))}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Command Modules &amp; Cooldowns</CardTitle>
            <CardDescription>
              Enable individual OwO commands and tune randomized cooldown intervals (in seconds).
            </CardDescription>
          </CardHeader>
          <CardContent className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {/* Hunt */}
            <div className="space-y-3 rounded-lg border border-border/70 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold">Hunt</p>
                  <p className="text-xs text-muted-foreground">Catch animals periodically</p>
                </div>
                <Switch
                  aria-label="Enable Hunt"
                  checked={cmds.hunt.enabled}
                  onCheckedChange={(checked) => updateCommand('hunt', { enabled: checked })}
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <Label htmlFor="owo-hunt-min" className="text-xs">Min (sec)</Label>
                  <NumberInput
                    id="owo-hunt-min"
                    min={15}
                    max={3600}
                    value={cmds.hunt.minSec}
                    onChange={(n) => updateCommand('hunt', { minSec: n })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="owo-hunt-max" className="text-xs">Max (sec)</Label>
                  <NumberInput
                    id="owo-hunt-max"
                    min={15}
                    max={3600}
                    value={cmds.hunt.maxSec}
                    onChange={(n) => updateCommand('hunt', { maxSec: n })}
                  />
                </div>
              </div>
            </div>

            {/* Battle */}
            <div className="space-y-3 rounded-lg border border-border/70 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold">Battle</p>
                  <p className="text-xs text-muted-foreground">Fight pets for XP &amp; streaks</p>
                </div>
                <Switch
                  aria-label="Enable Battle"
                  checked={cmds.battle.enabled}
                  onCheckedChange={(checked) => updateCommand('battle', { enabled: checked })}
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <Label htmlFor="owo-battle-min" className="text-xs">Min (sec)</Label>
                  <NumberInput
                    id="owo-battle-min"
                    min={15}
                    max={3600}
                    value={cmds.battle.minSec}
                    onChange={(n) => updateCommand('battle', { minSec: n })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="owo-battle-max" className="text-xs">Max (sec)</Label>
                  <NumberInput
                    id="owo-battle-max"
                    min={15}
                    max={3600}
                    value={cmds.battle.maxSec}
                    onChange={(n) => updateCommand('battle', { maxSec: n })}
                  />
                </div>
              </div>
            </div>

            {/* OwO Text */}
            <div className="space-y-3 rounded-lg border border-border/70 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold">OwO Text</p>
                  <p className="text-xs text-muted-foreground">Send random owo / uwu messages</p>
                </div>
                <Switch
                  aria-label="Enable OwO Text"
                  checked={cmds.owoText.enabled}
                  onCheckedChange={(checked) => updateCommand('owoText', { enabled: checked })}
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <Label htmlFor="owo-text-min" className="text-xs">Min (sec)</Label>
                  <NumberInput
                    id="owo-text-min"
                    min={10}
                    max={3600}
                    value={cmds.owoText.minSec}
                    onChange={(n) => updateCommand('owoText', { minSec: n })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="owo-text-max" className="text-xs">Max (sec)</Label>
                  <NumberInput
                    id="owo-text-max"
                    min={10}
                    max={3600}
                    value={cmds.owoText.maxSec}
                    onChange={(n) => updateCommand('owoText', { maxSec: n })}
                  />
                </div>
              </div>
            </div>

            {/* Daily + Cookie + Lottery */}
            <div className="space-y-3 rounded-lg border border-border/70 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold">Daily &amp; Once-a-Day Tasks</p>
                  <p className="text-xs text-muted-foreground">Daily reward, cookie, and lottery</p>
                </div>
              </div>
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="owo-daily-en" className="text-xs font-medium">
                    Auto Daily (24h)
                  </Label>
                  <Switch
                    id="owo-daily-en"
                    size="sm"
                    checked={cmds.daily.enabled}
                    onCheckedChange={(checked) => updateCommand('daily', { enabled: checked })}
                  />
                </div>

                <div className="space-y-1.5 border-t border-border/50 pt-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="owo-cookie-en" className="text-xs font-medium">
                      Auto Cookie (24h)
                    </Label>
                    <Switch
                      id="owo-cookie-en"
                      size="sm"
                      checked={cmds.cookie.enabled}
                      onCheckedChange={(checked) => updateCommand('cookie', { enabled: checked })}
                    />
                  </div>
                  <Input
                    value={cmds.cookie.targetUserId}
                    placeholder="Target User ID (required for cookie)"
                    className="h-8 font-mono text-xs"
                    onChange={(e) =>
                      updateCommand('cookie', { targetUserId: e.target.value })
                    }
                  />
                </div>

                <div className="space-y-1.5 border-t border-border/50 pt-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="owo-lottery-en" className="text-xs font-medium">
                      Auto Lottery (24h)
                    </Label>
                    <Switch
                      id="owo-lottery-en"
                      size="sm"
                      checked={cmds.lottery.enabled}
                      onCheckedChange={(checked) => updateCommand('lottery', { enabled: checked })}
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <Label htmlFor="owo-lottery-amt" className="shrink-0 text-xs text-muted-foreground">
                      Bet amount
                    </Label>
                    <NumberInput
                      id="owo-lottery-amt"
                      min={1}
                      max={250000}
                      value={cmds.lottery.amount}
                      className="h-8 text-xs"
                      onChange={(n) => updateCommand('lottery', { amount: n })}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Pray */}
            <div className="space-y-3 rounded-lg border border-border/70 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold">Pray</p>
                  <p className="text-xs text-muted-foreground">Self or mention a target user</p>
                </div>
                <Switch
                  aria-label="Enable Pray"
                  checked={cmds.pray.enabled}
                  onCheckedChange={(checked) => updateCommand('pray', { enabled: checked })}
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <Label htmlFor="owo-pray-min" className="text-xs">Min (sec)</Label>
                  <NumberInput
                    id="owo-pray-min"
                    min={300}
                    max={86400}
                    value={cmds.pray.minSec}
                    onChange={(n) => updateCommand('pray', { minSec: n })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="owo-pray-max" className="text-xs">Max (sec)</Label>
                  <NumberInput
                    id="owo-pray-max"
                    min={300}
                    max={86400}
                    value={cmds.pray.maxSec}
                    onChange={(n) => updateCommand('pray', { maxSec: n })}
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="owo-pray-target" className="text-xs">Target User ID (optional)</Label>
                <Input
                  id="owo-pray-target"
                  value={cmds.pray.targetUserId}
                  placeholder="Blank = self"
                  className="font-mono text-xs"
                  onChange={(e) => updateCommand('pray', { targetUserId: e.target.value })}
                />
              </div>
            </div>

            {/* Curse */}
            <div className="space-y-3 rounded-lg border border-border/70 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold">Curse</p>
                  <p className="text-xs text-muted-foreground">Self or mention a target user</p>
                </div>
                <Switch
                  aria-label="Enable Curse"
                  checked={cmds.curse.enabled}
                  onCheckedChange={(checked) => updateCommand('curse', { enabled: checked })}
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <Label htmlFor="owo-curse-min" className="text-xs">Min (sec)</Label>
                  <NumberInput
                    id="owo-curse-min"
                    min={300}
                    max={86400}
                    value={cmds.curse.minSec}
                    onChange={(n) => updateCommand('curse', { minSec: n })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="owo-curse-max" className="text-xs">Max (sec)</Label>
                  <NumberInput
                    id="owo-curse-max"
                    min={300}
                    max={86400}
                    value={cmds.curse.maxSec}
                    onChange={(n) => updateCommand('curse', { maxSec: n })}
                  />
                </div>
              </div>
              <div className="space-y-1">
                <Label htmlFor="owo-curse-target" className="text-xs">Target User ID (optional)</Label>
                <Input
                  id="owo-curse-target"
                  value={cmds.curse.targetUserId}
                  placeholder="Blank = self"
                  className="font-mono text-xs"
                  onChange={(e) => updateCommand('curse', { targetUserId: e.target.value })}
                />
              </div>
            </div>

            {/* Auto Sell */}
            <div className="space-y-3 rounded-lg border border-border/70 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold">Auto Sell</p>
                  <p className="text-xs text-muted-foreground">Sell selected animal rarities</p>
                </div>
                <Switch
                  aria-label="Enable Auto Sell"
                  checked={cmds.sell.enabled}
                  onCheckedChange={(checked) => updateCommand('sell', { enabled: checked })}
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <Label htmlFor="owo-sell-min" className="text-xs">Min (sec)</Label>
                  <NumberInput
                    id="owo-sell-min"
                    min={30}
                    max={86400}
                    value={cmds.sell.minSec}
                    onChange={(n) => updateCommand('sell', { minSec: n })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="owo-sell-max" className="text-xs">Max (sec)</Label>
                  <NumberInput
                    id="owo-sell-max"
                    min={30}
                    max={86400}
                    value={cmds.sell.maxSec}
                    onChange={(n) => updateCommand('sell', { maxSec: n })}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Rarities</Label>
                <RarityPicker
                  selected={cmds.sell.rarities}
                  onChange={(rarities) => updateCommand('sell', { rarities })}
                />
              </div>
            </div>

            {/* Auto Sacrifice */}
            <div className="space-y-3 rounded-lg border border-border/70 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold">Auto Sacrifice</p>
                  <p className="text-xs text-muted-foreground">Sacrifice selected rarities for essence</p>
                </div>
                <Switch
                  aria-label="Enable Auto Sacrifice"
                  checked={cmds.sac.enabled}
                  onCheckedChange={(checked) => updateCommand('sac', { enabled: checked })}
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <Label htmlFor="owo-sac-min" className="text-xs">Min (sec)</Label>
                  <NumberInput
                    id="owo-sac-min"
                    min={30}
                    max={86400}
                    value={cmds.sac.minSec}
                    onChange={(n) => updateCommand('sac', { minSec: n })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="owo-sac-max" className="text-xs">Max (sec)</Label>
                  <NumberInput
                    id="owo-sac-max"
                    min={30}
                    max={86400}
                    value={cmds.sac.maxSec}
                    onChange={(n) => updateCommand('sac', { maxSec: n })}
                  />
                </div>
              </div>
              <div className="space-y-1.5">
                <Label className="text-xs">Rarities</Label>
                <RarityPicker
                  selected={cmds.sac.rarities}
                  onChange={(rarities) => updateCommand('sac', { rarities })}
                />
              </div>
            </div>

            {/* Coinflip */}
            <div className="space-y-3 rounded-lg border border-border/70 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold">Coinflip</p>
                  <p className="text-xs text-muted-foreground">Auto-stops if session loss hits maxLoss</p>
                </div>
                <Switch
                  aria-label="Enable Coinflip"
                  checked={cmds.coinflip.enabled}
                  onCheckedChange={(checked) => updateCommand('coinflip', { enabled: checked })}
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <Label htmlFor="owo-cf-min" className="text-xs">Min (sec)</Label>
                  <NumberInput
                    id="owo-cf-min"
                    min={15}
                    max={3600}
                    value={cmds.coinflip.minSec}
                    onChange={(n) => updateCommand('coinflip', { minSec: n })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="owo-cf-max" className="text-xs">Max (sec)</Label>
                  <NumberInput
                    id="owo-cf-max"
                    min={15}
                    max={3600}
                    value={cmds.coinflip.maxSec}
                    onChange={(n) => updateCommand('coinflip', { maxSec: n })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="owo-cf-bet" className="text-xs">Bet</Label>
                  <NumberInput
                    id="owo-cf-bet"
                    min={1}
                    max={250000}
                    value={cmds.coinflip.bet}
                    onChange={(n) => updateCommand('coinflip', { bet: n })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="owo-cf-side" className="text-xs">Side</Label>
                  <Select
                    value={cmds.coinflip.side}
                    onValueChange={(val) =>
                      updateCommand('coinflip', { side: (val === 'tails' ? 'tails' : 'heads') as OwoCoinSide })
                    }
                  >
                    <SelectTrigger id="owo-cf-side">
                      <SelectValue placeholder="Side" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="heads">Heads</SelectItem>
                      <SelectItem value="tails">Tails</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="col-span-2 space-y-1">
                  <Label htmlFor="owo-cf-maxloss" className="text-xs">Max Session Loss (0 = unlimited)</Label>
                  <NumberInput
                    id="owo-cf-maxloss"
                    min={0}
                    max={1_000_000_000}
                    value={cmds.coinflip.maxLoss}
                    onChange={(n) => updateCommand('coinflip', { maxLoss: n })}
                  />
                </div>
              </div>
            </div>

            {/* Slots */}
            <div className="space-y-3 rounded-lg border border-border/70 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold">Slots</p>
                  <p className="text-xs text-muted-foreground">Auto-stops if session loss hits maxLoss</p>
                </div>
                <Switch
                  aria-label="Enable Slots"
                  checked={cmds.slots.enabled}
                  onCheckedChange={(checked) => updateCommand('slots', { enabled: checked })}
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <Label htmlFor="owo-slots-min" className="text-xs">Min (sec)</Label>
                  <NumberInput
                    id="owo-slots-min"
                    min={15}
                    max={3600}
                    value={cmds.slots.minSec}
                    onChange={(n) => updateCommand('slots', { minSec: n })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="owo-slots-max" className="text-xs">Max (sec)</Label>
                  <NumberInput
                    id="owo-slots-max"
                    min={15}
                    max={3600}
                    value={cmds.slots.maxSec}
                    onChange={(n) => updateCommand('slots', { maxSec: n })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="owo-slots-bet" className="text-xs">Bet</Label>
                  <NumberInput
                    id="owo-slots-bet"
                    min={1}
                    max={250000}
                    value={cmds.slots.bet}
                    onChange={(n) => updateCommand('slots', { bet: n })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="owo-slots-maxloss" className="text-xs">Max Loss (0 = off)</Label>
                  <NumberInput
                    id="owo-slots-maxloss"
                    min={0}
                    max={1_000_000_000}
                    value={cmds.slots.maxLoss}
                    onChange={(n) => updateCommand('slots', { maxLoss: n })}
                  />
                </div>
              </div>
            </div>
          </CardContent>
        </Card>

        <BreakConfigCard
          prefix="owo"
          value={form.breakConfig}
          onChange={(nextBreak) => updateForm((p) => ({ ...p, breakConfig: nextBreak }))}
        />

        <div className="flex flex-wrap items-center justify-end gap-2">
          {isDirty ? (
            <Button
              type="button"
              variant="outline"
              disabled={saveMutation.isPending}
              onClick={() => setDraft(null)}
            >
              <RotateCcwIcon aria-hidden="true" className="size-3.5" />
              Discard Changes
            </Button>
          ) : null}
          <Button type="submit" disabled={saveMutation.isPending}>
            {saveMutation.isPending ? (
              <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
            ) : (
              <SaveIcon aria-hidden="true" className="size-3.5" />
            )}
            Save Config
          </Button>
        </div>
      </form>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <LiveLogPanel
            title="OwO Bot Logs"
            description="Live automation activity ring buffer."
            logs={runtime.logs}
            emptyMessage="No OwO Bot log entries yet."
            downloadFilename="owo-bot.log"
            quickFilters={FARMING_LOG_FILTERS}
          />
        </div>
        <div className="lg:col-span-4">
          <RecentOwoEventsPanel events={runtime.recentEvents} />
        </div>
      </div>
    </div>
  )
}

export function FarmingPage() {
  const { data: session } = useSession()
  const activeAccount = session?.status === 'authenticated' ? session.data.activeAccount : null
  const accountScope = activeAccount === null ? 'none' : String(activeAccount)
  const hidden = useDocumentHidden()

  const [activeTab, setActiveTab] = useState<FarmingTab>('fisher')

  const guildsQuery = useFarmingGuilds(activeAccount)
  // Lightweight status lookups so tab badges reflect live state even on the inactive tab
  const fisherStatusPeek = useFisherStatus(hidden, activeAccount)
  const owoStatusPeek = useOwoStatus(hidden, activeAccount)

  return (
    <div className="space-y-4">
      <PageHeader
        title="Farming"
        description="Virtual Fisher & OwO Bot automation with anti-24/7 scheduled breaks and manual/OCR CAPTCHA pause."
      />

      <Tabs
        value={activeTab}
        onValueChange={(next) => setActiveTab(next === 'owo' ? 'owo' : 'fisher')}
        className="space-y-4"
      >
        <TabsList>
          <TabsTrigger value="fisher">
            <FishIcon aria-hidden="true" className="size-4" />
            Virtual Fisher
            <TabStatusDot status={fisherStatusPeek.data?.runtime.status} />
          </TabsTrigger>
          <TabsTrigger value="owo">
            <SparklesIcon aria-hidden="true" className="size-4" />
            OwO Bot
            <TabStatusDot status={owoStatusPeek.data?.runtime.status} />
          </TabsTrigger>
        </TabsList>

        <TabsContent value="fisher">
          <FisherTabSection
            accountIndex={activeAccount}
            accountScope={accountScope}
            hidden={hidden}
            guilds={guildsQuery.data ?? []}
            guildsLoading={guildsQuery.isFetching}
            onRefreshGuilds={() => void guildsQuery.refetch()}
          />
        </TabsContent>

        <TabsContent value="owo">
          <OwoTabSection
            accountIndex={activeAccount}
            accountScope={accountScope}
            hidden={hidden}
            guilds={guildsQuery.data ?? []}
            guildsLoading={guildsQuery.isFetching}
            onRefreshGuilds={() => void guildsQuery.refetch()}
          />
        </TabsContent>
      </Tabs>
    </div>
  )
}
