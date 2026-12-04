import { useMemo } from 'react'
import type { Dispatch, FormEvent, SetStateAction } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from '@heroui/react'
import {
  CoinsIcon,
  FastForwardIcon,
  FishIcon,
  GiftIcon,
  LoaderCircleIcon,
  PauseIcon,
  PlayIcon,
  RotateCcwIcon,
  SaveIcon,
  SparklesIcon,
  SquareIcon,
  UserIcon,
} from 'lucide-react'

import {
  DEFAULT_FISHER_CONFIG,
  farmingKeys,
  pauseFisher,
  resumeFisher,
  saveFisherConfig,
  skipFisherBreak,
  startFisher,
  stopFisher,
  triggerFisherAction,
  useFarmingChannels,
  useFisherStatus,
} from '@/api/farming'
import type { FarmingGuildOption, FisherAction, FisherConfig } from '@/api/farming'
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
import { Separator } from '@/components/ui/separator'
import { Skeleton } from '@/components/ui/skeleton'
import { friendlyErrorMessage } from '@/lib/errors'
import { formatUptime } from '@/lib/format'
import {
  FARMING_LOG_FILTERS,
  cloneFisherConfig,
  formatBreakKpi,
  formatShortTime,
} from './farming-helpers'
import {
  BreakConfigCard,
  CaptchaWarningBanner,
  KpiCard,
  NumberInput,
  RecentCatchesPanel,
  StatusBadge,
  TargetChannelCard,
  ToggleRow,
} from './farming-shared'

export function FisherTabSection({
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
  draft: { scope: string; values: FisherConfig } | null
  setDraft: Dispatch<SetStateAction<{ scope: string; values: FisherConfig } | null>>
}) {
  const queryClient = useQueryClient()
  const statusQuery = useFisherStatus(hidden, accountIndex)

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
      toast.danger(friendlyErrorMessage(err, 'Could not save Virtual Fisher configuration.')),
  })

  const startMutation = useMutation({
    mutationFn: startFisher,
    onSuccess: async () => {
      await invalidate()
      toast.success('Virtual Fisher started')
    },
    onError: (err) => toast.danger(friendlyErrorMessage(err, 'Could not start Virtual Fisher.')),
  })

  const stopMutation = useMutation({
    mutationFn: stopFisher,
    onSuccess: async () => {
      await invalidate()
      toast.success('Virtual Fisher stopped')
    },
    onError: (err) => toast.danger(friendlyErrorMessage(err, 'Could not stop Virtual Fisher.')),
  })

  const pauseMutation = useMutation({
    mutationFn: pauseFisher,
    onSuccess: async () => {
      await invalidate()
      toast.success('Virtual Fisher paused')
    },
    onError: (err) => toast.danger(friendlyErrorMessage(err, 'Could not pause Virtual Fisher.')),
  })

  const resumeMutation = useMutation({
    mutationFn: resumeFisher,
    onSuccess: async () => {
      await invalidate()
      toast.success('Virtual Fisher resumed')
    },
    onError: (err) => toast.danger(friendlyErrorMessage(err, 'Could not resume Virtual Fisher.')),
  })

  const skipBreakMutation = useMutation({
    mutationFn: skipFisherBreak,
    onSuccess: async () => {
      await invalidate()
      toast.success('Break skipped — resuming fishing')
    },
    onError: (err) => toast.danger(friendlyErrorMessage(err, 'Could not skip break.')),
  })

  const actionMutation = useMutation({
    mutationFn: triggerFisherAction,
    onSuccess: async (_res, action) => {
      await invalidate()
      toast.success(`Triggered Fisher action: ${action.replace(/_/g, ' ')}`)
    },
    onError: (err) => toast.danger(friendlyErrorMessage(err, 'Could not run Fisher action.')),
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
              <div className="space-y-1.5 rounded-[3px] border border-separator bg-secondary/40 p-3.5">
                <Label htmlFor="fisher-ocr-key" className="text-xs font-semibold">
                  OCR.space API Key
                </Label>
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
                  <code className="rounded-[3px] border border-separator bg-card px-1 py-0.5 font-mono text-xs font-medium text-foreground">
                    OCR_API_KEY
                  </code>
                  . If OCR fails, fishing stays paused for manual verification.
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
            title="Virtual Fisher Logs"
            description="Live automation activity ring buffer."
            logs={runtime.logs}
            emptyMessage="No Virtual Fisher log entries yet."
            downloadFilename="virtual-fisher.log"
            quickFilters={FARMING_LOG_FILTERS}
          />
        </div>
        <div className="min-w-0 lg:col-span-4">
          <RecentCatchesPanel catches={runtime.recentCatches} />
        </div>
      </div>
    </div>
  )
}
