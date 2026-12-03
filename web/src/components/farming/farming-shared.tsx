import { useState } from 'react'
import {
  ClockIcon,
  LoaderCircleIcon,
  MoonIcon,
  PauseIcon,
  PlayIcon,
  RefreshCwIcon,
  ShieldAlertIcon,
} from 'lucide-react'

import { OWO_RARITIES } from '@/api/farming'
import type {
  BreakConfig,
  FarmingChannelOption,
  FarmingGuildOption,
  FarmingRunStatus,
  FisherCatchEntry,
  OwoEventEntry,
  OwoRarity,
} from '@/api/farming'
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'
import { formatShortTime } from './farming-helpers'

export function StatusBadge({ status }: { status: FarmingRunStatus }) {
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

export function TabStatusDot({ status }: { status?: FarmingRunStatus }) {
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

export function KpiCard({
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

export function NumberInput({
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

export function ToggleRow({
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

export function CaptchaWarningBanner({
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

export function TargetChannelCard({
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

export function BreakConfigCard({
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

export function RecentCatchesPanel({ catches }: { catches: FisherCatchEntry[] }) {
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

export function RecentOwoEventsPanel({ events }: { events: OwoEventEntry[] }) {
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

export function RarityPicker({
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
