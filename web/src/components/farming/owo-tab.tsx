import { useMemo } from 'react'
import type { Dispatch, FormEvent, SetStateAction } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from '@heroui/react'
import {
  ActivityIcon,
  AwardIcon,
  CoinsIcon,
  FastForwardIcon,
  GiftIcon,
  LoaderCircleIcon,
  PackageIcon,
  PauseIcon,
  PlayIcon,
  RotateCcwIcon,
  SaveIcon,
  ShoppingBagIcon,
  SquareIcon,
  SwordsIcon,
} from 'lucide-react'

import {
  DEFAULT_OWO_CONFIG,
  farmingKeys,
  pauseOwo,
  resumeOwo,
  saveOwoConfig,
  skipOwoBreak,
  startOwo,
  stopOwo,
  triggerOwoAction,
  useFarmingChannels,
  useOwoStatus,
} from '@/api/farming'
import type {
  FarmingGuildOption,
  OwoAction,
  OwoCoinSide,
  OwoCommandsConfig,
  OwoConfig,
} from '@/api/farming'
import { ErrorState } from '@/components/commands/list-states'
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Skeleton } from '@/components/ui/skeleton'
import { Switch } from '@/components/ui/switch'
import { friendlyErrorMessage } from '@/lib/errors'
import { formatUptime } from '@/lib/format'
import {
  FARMING_LOG_FILTERS,
  cloneOwoConfig,
  formatBreakKpi,
} from './farming-helpers'
import {
  BreakConfigCard,
  CaptchaWarningBanner,
  KpiCard,
  NumberInput,
  RarityPicker,
  RecentOwoEventsPanel,
  StatusBadge,
  TargetChannelCard,
  ToggleRow,
} from './farming-shared'

export function OwoTabSection({
  accountIndex,
  accountScope,
  hidden,
  guilds,
  guildsLoading,
  onRefreshGuilds,
  draft,
  setDraft,
}: {
  accountIndex: number | null
  accountScope: string
  hidden: boolean
  guilds: FarmingGuildOption[]
  guildsLoading: boolean
  onRefreshGuilds: () => void
  draft: { scope: string; values: OwoConfig } | null
  setDraft: Dispatch<SetStateAction<{ scope: string; values: OwoConfig } | null>>
}) {
  const queryClient = useQueryClient()
  const statusQuery = useOwoStatus(hidden, accountIndex)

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
    onError: (err) => toast.danger(friendlyErrorMessage(err, 'Could not save OwO Bot configuration.')),
  })

  const startMutation = useMutation({
    mutationFn: startOwo,
    onSuccess: async () => {
      await invalidate()
      toast.success('OwO Bot started')
    },
    onError: (err) => toast.danger(friendlyErrorMessage(err, 'Could not start OwO Bot.')),
  })

  const stopMutation = useMutation({
    mutationFn: stopOwo,
    onSuccess: async () => {
      await invalidate()
      toast.success('OwO Bot stopped')
    },
    onError: (err) => toast.danger(friendlyErrorMessage(err, 'Could not stop OwO Bot.')),
  })

  const pauseMutation = useMutation({
    mutationFn: pauseOwo,
    onSuccess: async () => {
      await invalidate()
      toast.success('OwO Bot paused')
    },
    onError: (err) => toast.danger(friendlyErrorMessage(err, 'Could not pause OwO Bot.')),
  })

  const resumeMutation = useMutation({
    mutationFn: resumeOwo,
    onSuccess: async () => {
      await invalidate()
      toast.success('OwO Bot resumed')
    },
    onError: (err) => toast.danger(friendlyErrorMessage(err, 'Could not resume OwO Bot.')),
  })

  const skipBreakMutation = useMutation({
    mutationFn: skipOwoBreak,
    onSuccess: async () => {
      await invalidate()
      toast.success('Break skipped — resuming OwO farming')
    },
    onError: (err) => toast.danger(friendlyErrorMessage(err, 'Could not skip break.')),
  })

  const actionMutation = useMutation({
    mutationFn: triggerOwoAction,
    onSuccess: async (_res, action) => {
      await invalidate()
      toast.success(`Sent OwO command: ${action}`)
    },
    onError: (err) => toast.danger(friendlyErrorMessage(err, 'Could not trigger OwO command.')),
  })

  if (statusQuery.isPending) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-32 w-full rounded-[4px]" />
        <Skeleton className="h-64 w-full rounded-[4px]" />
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
            <div className="flex flex-wrap items-center justify-start gap-2 sm:justify-end">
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
            <div className="space-y-3 rounded-[3px] border border-separator bg-secondary/40 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-foreground">Hunt</p>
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
                  <Label htmlFor="owo-hunt-min" className="text-xs font-medium text-muted-foreground">Min (sec)</Label>
                  <NumberInput
                    id="owo-hunt-min"
                    min={15}
                    max={3600}
                    value={cmds.hunt.minSec}
                    onChange={(n) => updateCommand('hunt', { minSec: n })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="owo-hunt-max" className="text-xs font-medium text-muted-foreground">Max (sec)</Label>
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
            <div className="space-y-3 rounded-[3px] border border-separator bg-secondary/40 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-foreground">Battle</p>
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
                  <Label htmlFor="owo-battle-min" className="text-xs font-medium text-muted-foreground">Min (sec)</Label>
                  <NumberInput
                    id="owo-battle-min"
                    min={15}
                    max={3600}
                    value={cmds.battle.minSec}
                    onChange={(n) => updateCommand('battle', { minSec: n })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="owo-battle-max" className="text-xs font-medium text-muted-foreground">Max (sec)</Label>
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
            <div className="space-y-3 rounded-[3px] border border-separator bg-secondary/40 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-foreground">OwO Text</p>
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
                  <Label htmlFor="owo-text-min" className="text-xs font-medium text-muted-foreground">Min (sec)</Label>
                  <NumberInput
                    id="owo-text-min"
                    min={10}
                    max={3600}
                    value={cmds.owoText.minSec}
                    onChange={(n) => updateCommand('owoText', { minSec: n })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="owo-text-max" className="text-xs font-medium text-muted-foreground">Max (sec)</Label>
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
            <div className="space-y-3 rounded-[3px] border border-separator bg-secondary/40 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-foreground">Daily &amp; Once-a-Day Tasks</p>
                  <p className="text-xs text-muted-foreground">Daily reward, cookie, and lottery</p>
                </div>
              </div>
              <div className="space-y-2.5">
                <div className="flex items-center justify-between">
                  <Label htmlFor="owo-daily-en" className="text-xs font-medium text-foreground">
                    Auto Daily (24h)
                  </Label>
                  <Switch
                    id="owo-daily-en"
                    size="sm"
                    checked={cmds.daily.enabled}
                    onCheckedChange={(checked) => updateCommand('daily', { enabled: checked })}
                  />
                </div>

                <div className="space-y-1.5 border-t border-separator pt-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="owo-cookie-en" className="text-xs font-medium text-foreground">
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

                <div className="space-y-1.5 border-t border-separator pt-2">
                  <div className="flex items-center justify-between">
                    <Label htmlFor="owo-lottery-en" className="text-xs font-medium text-foreground">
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
                    <Label htmlFor="owo-lottery-amt" className="shrink-0 text-xs font-medium text-muted-foreground">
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
            <div className="space-y-3 rounded-[3px] border border-separator bg-secondary/40 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-foreground">Pray</p>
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
                  <Label htmlFor="owo-pray-min" className="text-xs font-medium text-muted-foreground">Min (sec)</Label>
                  <NumberInput
                    id="owo-pray-min"
                    min={300}
                    max={86400}
                    value={cmds.pray.minSec}
                    onChange={(n) => updateCommand('pray', { minSec: n })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="owo-pray-max" className="text-xs font-medium text-muted-foreground">Max (sec)</Label>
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
                <Label htmlFor="owo-pray-target" className="text-xs font-medium text-muted-foreground">Target User ID (optional)</Label>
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
            <div className="space-y-3 rounded-[3px] border border-separator bg-secondary/40 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-foreground">Curse</p>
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
                  <Label htmlFor="owo-curse-min" className="text-xs font-medium text-muted-foreground">Min (sec)</Label>
                  <NumberInput
                    id="owo-curse-min"
                    min={300}
                    max={86400}
                    value={cmds.curse.minSec}
                    onChange={(n) => updateCommand('curse', { minSec: n })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="owo-curse-max" className="text-xs font-medium text-muted-foreground">Max (sec)</Label>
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
                <Label htmlFor="owo-curse-target" className="text-xs font-medium text-muted-foreground">Target User ID (optional)</Label>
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
            <div className="space-y-3 rounded-[3px] border border-separator bg-secondary/40 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-foreground">Auto Sell</p>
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
                  <Label htmlFor="owo-sell-min" className="text-xs font-medium text-muted-foreground">Min (sec)</Label>
                  <NumberInput
                    id="owo-sell-min"
                    min={30}
                    max={86400}
                    value={cmds.sell.minSec}
                    onChange={(n) => updateCommand('sell', { minSec: n })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="owo-sell-max" className="text-xs font-medium text-muted-foreground">Max (sec)</Label>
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
                <Label className="text-xs font-medium text-muted-foreground">Rarities</Label>
                <RarityPicker
                  selected={cmds.sell.rarities}
                  onChange={(rarities) => updateCommand('sell', { rarities })}
                />
              </div>
            </div>

            {/* Auto Sacrifice */}
            <div className="space-y-3 rounded-[3px] border border-separator bg-secondary/40 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-foreground">Auto Sacrifice</p>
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
                  <Label htmlFor="owo-sac-min" className="text-xs font-medium text-muted-foreground">Min (sec)</Label>
                  <NumberInput
                    id="owo-sac-min"
                    min={30}
                    max={86400}
                    value={cmds.sac.minSec}
                    onChange={(n) => updateCommand('sac', { minSec: n })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="owo-sac-max" className="text-xs font-medium text-muted-foreground">Max (sec)</Label>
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
                <Label className="text-xs font-medium text-muted-foreground">Rarities</Label>
                <RarityPicker
                  selected={cmds.sac.rarities}
                  onChange={(rarities) => updateCommand('sac', { rarities })}
                />
              </div>
            </div>

            {/* Coinflip */}
            <div className="space-y-3 rounded-[3px] border border-separator bg-secondary/40 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-foreground">Coinflip</p>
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
                  <Label htmlFor="owo-cf-min" className="text-xs font-medium text-muted-foreground">Min (sec)</Label>
                  <NumberInput
                    id="owo-cf-min"
                    min={15}
                    max={3600}
                    value={cmds.coinflip.minSec}
                    onChange={(n) => updateCommand('coinflip', { minSec: n })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="owo-cf-max" className="text-xs font-medium text-muted-foreground">Max (sec)</Label>
                  <NumberInput
                    id="owo-cf-max"
                    min={15}
                    max={3600}
                    value={cmds.coinflip.maxSec}
                    onChange={(n) => updateCommand('coinflip', { maxSec: n })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="owo-cf-bet" className="text-xs font-medium text-muted-foreground">Bet</Label>
                  <NumberInput
                    id="owo-cf-bet"
                    min={1}
                    max={250000}
                    value={cmds.coinflip.bet}
                    onChange={(n) => updateCommand('coinflip', { bet: n })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="owo-cf-side" className="text-xs font-medium text-muted-foreground">Side</Label>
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
                  <Label htmlFor="owo-cf-maxloss" className="text-xs font-medium text-muted-foreground">Max Session Loss (0 = unlimited)</Label>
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
            <div className="space-y-3 rounded-[3px] border border-separator bg-secondary/40 p-3.5">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-foreground">Slots</p>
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
                  <Label htmlFor="owo-slots-min" className="text-xs font-medium text-muted-foreground">Min (sec)</Label>
                  <NumberInput
                    id="owo-slots-min"
                    min={15}
                    max={3600}
                    value={cmds.slots.minSec}
                    onChange={(n) => updateCommand('slots', { minSec: n })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="owo-slots-max" className="text-xs font-medium text-muted-foreground">Max (sec)</Label>
                  <NumberInput
                    id="owo-slots-max"
                    min={15}
                    max={3600}
                    value={cmds.slots.maxSec}
                    onChange={(n) => updateCommand('slots', { maxSec: n })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="owo-slots-bet" className="text-xs font-medium text-muted-foreground">Bet</Label>
                  <NumberInput
                    id="owo-slots-bet"
                    min={1}
                    max={250000}
                    value={cmds.slots.bet}
                    onChange={(n) => updateCommand('slots', { bet: n })}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="owo-slots-maxloss" className="text-xs font-medium text-muted-foreground">Max Loss (0 = off)</Label>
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

        <div className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-border bg-card px-4 py-3 shadow-xs">
          <span className="text-xs font-medium">
            {isDirty ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                <span className="inline-block size-2 rounded-[1px] bg-primary" aria-hidden="true" />
                Unsaved configuration changes
              </span>
            ) : (
              <span className="text-muted-foreground">Configuration synced</span>
            )}
          </span>
          <div className="flex flex-wrap items-center gap-2">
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
        </div>
      </form>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="min-w-0 lg:col-span-8">
          <LiveLogPanel
            title="OwO Bot Logs"
            description="Live automation activity ring buffer."
            logs={runtime.logs}
            emptyMessage="No OwO Bot log entries yet."
            downloadFilename="owo-bot.log"
            quickFilters={FARMING_LOG_FILTERS}
          />
        </div>
        <div className="min-w-0 lg:col-span-4">
          <RecentOwoEventsPanel events={runtime.recentEvents} />
        </div>
      </div>
    </div>
  )
}
