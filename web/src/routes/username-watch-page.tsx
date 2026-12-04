import { useEffect, useState } from 'react'
import {
  AtSignIcon,
  CheckCircle2Icon,
  ClockIcon,
  CoffeeIcon,
  GaugeIcon,
  LoaderCircleIcon,
  PauseIcon,
  PlayIcon,
  ShieldAlertIcon,
  TriangleAlertIcon,
} from 'lucide-react'
import { toast } from '@heroui/react'

import {
  useAddManualUsernames,
  useCheckSingleUsername,
  useClearUsernameWatch,
  useGenerateUsernames,
  useSaveUsernameWatchConfig,
  useStartUsernameWatch,
  useStopUsernameWatch,
  useUsernameWatch,
  type GenerateUsernamesInput,
  type UsernameWatchConfigPatch,
} from '@/api/username-watch'
import { ErrorState } from '@/components/commands/list-states'
import { PageHeader } from '@/components/commands/page-header'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { StatusPill } from '@/components/ui/status-badge'
import { AvailableListCard } from '@/components/usernames/available-list-card'
import { GeneratorCard } from '@/components/usernames/generator-card'
import { LiveFeedCard } from '@/components/usernames/live-feed-card'
import { formatEta, watchStatusMeta } from '@/components/usernames/watch-helpers'
import { useLiveStreamState } from '@/hooks/use-live-events'
import { friendlyErrorMessage } from '@/lib/errors'
import { formatDuration, formatNumber } from '@/lib/format'

function UsernameWatchSkeleton() {
  return (
    <div
      className="space-y-5"
      aria-busy="true"
      aria-label="Loading Username Availability"
    >
      <PageHeader
        title="Username Availability"
        description="Polite rate-limit-safe Discord username availability monitor with 50k 4-letter generator."
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <Skeleton key={index} className="h-24 w-full rounded-[4px]" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Skeleton className="h-96 w-full rounded-[4px] lg:col-span-5" />
        <div className="space-y-5 lg:col-span-7">
          <Skeleton className="h-52 w-full rounded-[4px]" />
          <Skeleton className="h-64 w-full rounded-[4px]" />
        </div>
      </div>
    </div>
  )
}

export function UsernameWatchPage() {
  const streamState = useLiveStreamState()
  const isSseLive = streamState === 'live'

  const watchQuery = useUsernameWatch()
  const generateUsernames = useGenerateUsernames()
  const addManual = useAddManualUsernames()
  const checkOne = useCheckSingleUsername()
  const saveConfig = useSaveUsernameWatchConfig()
  const startWatch = useStartUsernameWatch()
  const stopWatch = useStopUsernameWatch()
  const clearWatch = useClearUsernameWatch()

  const [nowMs, setNowMs] = useState(() => Date.now())

  const rateLimitUntil = watchQuery.data?.rateLimitUntil ?? 0
  const cooldownUntil = watchQuery.data?.cooldownUntil ?? 0
  const isRunning = watchQuery.data?.running ?? false
  const hasActiveTimer =
    rateLimitUntil > nowMs || (isRunning && cooldownUntil > nowMs)

  useEffect(() => {
    if (!hasActiveTimer) return
    const id = window.setInterval(() => {
      setNowMs(Date.now())
    }, 1000)
    return () => window.clearInterval(id)
  }, [hasActiveTimer])

  if (watchQuery.isPending) {
    return <UsernameWatchSkeleton />
  }

  if (watchQuery.isError || !watchQuery.data) {
    return (
      <div className="space-y-5">
        <PageHeader
          title="Username Availability"
          description="Polite rate-limit-safe Discord username availability monitor with 50k 4-letter generator."
        />
        <ErrorState
          error={watchQuery.error}
          onRetry={() => void watchQuery.refetch()}
        />
      </div>
    )
  }

  const snapshot = watchQuery.data
  const rateLimitRemainingSec =
    snapshot.rateLimitUntil > nowMs
      ? Math.max(1, Math.ceil((snapshot.rateLimitUntil - nowMs) / 1000))
      : 0
  const isRateLimited = rateLimitRemainingSec > 0

  const cooldownRemainingSec =
    snapshot.running && snapshot.cooldownUntil > nowMs
      ? Math.max(1, Math.ceil((snapshot.cooldownUntil - nowMs) / 1000))
      : 0
  const isCoolingDown = cooldownRemainingSec > 0

  const isCaptchaPaused = snapshot.lastStatus === 'paused_captcha'
  const isErrorPaused = snapshot.lastStatus === 'paused_error'

  const baseStatusMeta = watchStatusMeta(snapshot.lastStatus)
  const headerStatusMeta = isCoolingDown
    ? { tone: 'idle' as const, label: 'Cooling down' }
    : baseStatusMeta

  const progressPct =
    snapshot.totalQueued > 0
      ? Math.min(100, Math.round((snapshot.checkedCount / snapshot.totalQueued) * 100))
      : 0
  const etaLabel = formatEta(snapshot.etaSeconds, snapshot.remaining, snapshot.totalQueued)
  const togglePending = startWatch.isPending || stopWatch.isPending

  const handleToggleRun = () => {
    if (snapshot.running) {
      stopWatch.mutate(undefined, {
        onSuccess: () => {
          toast.success('Username watcher paused')
        },
        onError: (cause) => {
          toast.danger(friendlyErrorMessage(cause, 'Could not pause watcher.'))
        },
      })
      return
    }
    startWatch.mutate(undefined, {
      onSuccess: () => {
        toast.success('Username watcher started')
      },
      onError: (cause) => {
        toast.danger(friendlyErrorMessage(cause, 'Could not start watcher.'))
      },
    })
  }

  const handleGenerate = (input: GenerateUsernamesInput) => {
    generateUsernames.mutate(input, {
      onSuccess: ({ generated }) => {
        toast.success(`Generated ${formatNumber(generated)} usernames`, {
          description:
            input.mode === 'replace'
              ? 'Queue replaced and ready to scan.'
              : 'Appended unique handles to the queue.',
        })
      },
      onError: (cause) => {
        toast.danger(friendlyErrorMessage(cause, 'Could not generate usernames.'))
      },
    })
  }

  const handleAddManual = (usernames: string, onDone?: () => void) => {
    addManual.mutate(
      { usernames },
      {
        onSuccess: ({ added, invalid }) => {
          onDone?.()
          if (added === 0) {
            toast.warning('No new valid usernames added', {
              description:
                invalid > 0
                  ? `${formatNumber(invalid)} invalid or duplicate entries skipped.`
                  : 'All submitted usernames were already queued.',
            })
            return
          }
          toast.success(`Added ${formatNumber(added)} usernames to queue`, {
            description:
              invalid > 0
                ? `${formatNumber(invalid)} invalid entries skipped.`
                : undefined,
          })
        },
        onError: (cause) => {
          toast.danger(friendlyErrorMessage(cause, 'Could not add custom usernames.'))
        },
      },
    )
  }

  const handleCheckOne = (username: string, onDone?: () => void) => {
    checkOne.mutate(
      { username },
      {
        onSuccess: ({ outcome, username: checkedName, message }) => {
          onDone?.()
          if (outcome === 'available') {
            toast.success(`${checkedName} is available!`, {
              description: message ?? 'Added to the Available Usernames list.',
            })
          } else if (outcome === 'taken') {
            toast.info(`${checkedName} is taken`, {
              description: message,
            })
          } else if (outcome === 'rate_limited') {
            toast.warning(`Rate limited while checking ${checkedName}`, {
              description: message ?? 'Please wait before trying again.',
            })
          } else if (outcome === 'captcha') {
            toast.warning(`CAPTCHA challenge for ${checkedName}`, {
              description: message ?? 'Discord requested verification.',
            })
          } else {
            toast.danger(`Failed to check ${checkedName}`, {
              description: message,
            })
          }
        },
        onError: (cause) => {
          toast.danger(friendlyErrorMessage(cause, 'Could not check username.'))
        },
      },
    )
  }

  const handleSaveConfig = (patch: UsernameWatchConfigPatch) => {
    saveConfig.mutate(patch, {
      onSuccess: () => {
        toast.success('Pacing & alert settings saved')
      },
      onError: (cause) => {
        toast.danger(friendlyErrorMessage(cause, 'Could not save watcher settings.'))
      },
    })
  }

  const handleClearQueue = () => {
    clearWatch.mutate(
      { target: 'queue' },
      {
        onSuccess: () => {
          toast.success('Username queue cleared')
        },
        onError: (cause) => {
          toast.danger(friendlyErrorMessage(cause, 'Could not clear username queue.'))
        },
      },
    )
  }

  const handleClearAvailable = () => {
    clearWatch.mutate(
      { target: 'available' },
      {
        onSuccess: () => {
          toast.success('Available usernames list cleared')
        },
        onError: (cause) => {
          toast.danger(friendlyErrorMessage(cause, 'Could not clear available list.'))
        },
      },
    )
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Username Availability"
        description="Polite rate-limit-safe Discord username availability monitor with 50k 4-letter generator."
        actions={
          <>
            <StatusPill
              tone={isSseLive ? 'online' : 'offline'}
              pulse={isSseLive}
              label={isSseLive ? 'SSE Live' : 'Polling'}
            />

            <StatusPill
              tone={headerStatusMeta.tone}
              pulse={snapshot.running && !isCoolingDown}
              label={headerStatusMeta.label}
            />

            <Button
              type="button"
              size="sm"
              variant={snapshot.running ? 'outline' : 'default'}
              disabled={
                togglePending ||
                (!snapshot.running && snapshot.remaining === 0 && snapshot.totalQueued === 0)
              }
              onClick={handleToggleRun}
            >
              {togglePending ? (
                <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
              ) : snapshot.running ? (
                <PauseIcon aria-hidden="true" className="size-3.5" />
              ) : (
                <PlayIcon aria-hidden="true" className="size-3.5" />
              )}
              {snapshot.running ? 'Pause' : 'Start'}
            </Button>
          </>
        }
      />

      {(isCaptchaPaused || isErrorPaused) && (
        <Alert variant="destructive" role="alert">
          <TriangleAlertIcon aria-hidden="true" className="size-4" />
          <AlertTitle>
            {isCaptchaPaused
              ? 'CAPTCHA challenge detected — watcher paused'
              : 'Watcher paused due to an error'}
          </AlertTitle>
          <AlertDescription>
            {snapshot.lastMessage ||
              (isCaptchaPaused
                ? 'Discord requested a CAPTCHA. Wait a while or increase check delay before resuming.'
                : 'Check your Discord connection and settings before restarting.')}
          </AlertDescription>
        </Alert>
      )}

      {isRateLimited && (
        <Alert variant="default" role="status">
          <ClockIcon aria-hidden="true" className="size-4 text-warning" />
          <AlertTitle className="font-mono tabular-nums">
            Rate limit active · resumes in {formatDuration(rateLimitRemainingSec)}
          </AlertTitle>
          <AlertDescription>
            {snapshot.lastMessage ||
              'Discord returned HTTP 429. Respecting Retry-After before sending the next request.'}
          </AlertDescription>
        </Alert>
      )}

      {isCoolingDown && (
        <Alert variant="default" role="status">
          <CoffeeIcon aria-hidden="true" className="size-4 text-info" />
          <AlertTitle className="font-mono tabular-nums">
            Cooling down · resumes in {formatDuration(cooldownRemainingSec)}
          </AlertTitle>
          <AlertDescription>
            {snapshot.lastMessage ||
              `Resting safely after ${formatNumber(snapshot.cooldownEvery)} checks to protect your IP and account.`}
          </AlertDescription>
        </Alert>
      )}

      <Card className="gap-0 overflow-hidden p-0">
        <div className="grid grid-cols-2 lg:grid-cols-4 [&>*]:border-separator [&>*:nth-child(even)]:border-l [&>*:nth-child(n+3)]:border-t lg:[&>*:nth-child(n+3)]:border-t-0 lg:[&>*:not(:first-child)]:border-l">
          <div className="flex min-w-0 flex-col justify-between gap-2 px-3 py-3 sm:px-4 sm:py-3.5">
            <div className="flex items-center justify-between gap-1.5">
              <div className="flex min-w-0 items-center gap-1.5">
                <GaugeIcon
                  aria-hidden="true"
                  className="size-4 shrink-0 text-muted-foreground"
                />
                <span className="text-xs leading-snug font-medium text-muted-foreground">
                  Progress
                </span>
              </div>
              <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                {progressPct}%
              </span>
            </div>
            <div className="font-mono text-base font-bold leading-snug tracking-tight tabular-nums text-foreground sm:text-lg">
              {formatNumber(snapshot.checkedCount)} / {formatNumber(snapshot.totalQueued)}
            </div>
            <div className="space-y-1">
              <Progress
                value={progressPct}
                max={100}
                aria-label="Username queue progress"
              />
              <p className="font-mono text-xs leading-snug tabular-nums text-muted-foreground">
                ETA {etaLabel}
              </p>
            </div>
          </div>

          <div className="flex min-w-0 flex-col justify-between gap-1.5 px-3 py-3 sm:px-4 sm:py-3.5">
            <div className="flex items-center gap-1.5">
              <CheckCircle2Icon
                aria-hidden="true"
                className="size-4 shrink-0 text-success"
              />
              <span className="text-xs leading-snug font-medium text-muted-foreground">
                Available
              </span>
            </div>
            <div
              className={`font-mono text-lg font-bold leading-none tracking-tight tabular-nums sm:text-xl ${
                snapshot.availableCount > 0 ? 'text-success' : 'text-foreground'
              }`}
            >
              {formatNumber(snapshot.availableCount)}
            </div>
            <p className="text-xs leading-snug text-muted-foreground">
              {snapshot.availableCount === 1
                ? 'Open handle discovered'
                : 'Open handles discovered'}
            </p>
          </div>

          <div className="flex min-w-0 flex-col justify-between gap-1.5 px-3 py-3 sm:px-4 sm:py-3.5">
            <div className="flex items-center gap-1.5">
              <AtSignIcon
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground"
              />
              <span className="text-xs leading-snug font-medium text-muted-foreground">
                Taken
              </span>
            </div>
            <div className="font-mono text-lg font-bold leading-none tracking-tight tabular-nums text-foreground sm:text-xl">
              {formatNumber(snapshot.takenCount)}
            </div>
            <p className="font-mono text-xs leading-snug tabular-nums text-muted-foreground">
              {formatNumber(snapshot.remaining)} left in queue
            </p>
          </div>

          <div className="flex min-w-0 flex-col justify-between gap-1.5 px-3 py-3 sm:px-4 sm:py-3.5">
            <div className="flex items-center gap-1.5">
              <ShieldAlertIcon
                aria-hidden="true"
                className="size-4 shrink-0 text-warning"
              />
              <span className="text-xs leading-snug font-medium text-muted-foreground">
                Rate Limits / Errors
              </span>
            </div>
            <div className="font-mono text-lg font-bold leading-none tracking-tight tabular-nums text-foreground sm:text-xl">
              {formatNumber(snapshot.rateLimitHits)} / {formatNumber(snapshot.errorCount)}
            </div>
            <p className="font-mono text-xs leading-snug tabular-nums text-muted-foreground">
              Delay {formatNumber(snapshot.delayMs)} ms
              {snapshot.cooldownEvery > 0
                ? ` · rest ${snapshot.cooldownMinutes}m/${formatNumber(snapshot.cooldownEvery)}`
                : ''}
            </p>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
        <div className="lg:col-span-5">
          <GeneratorCard
            delayMs={snapshot.delayMs}
            notifyWebhook={snapshot.notifyWebhook}
            cooldownEvery={snapshot.cooldownEvery}
            cooldownMinutes={snapshot.cooldownMinutes}
            checksSinceCooldown={snapshot.checksSinceCooldown}
            totalQueued={snapshot.totalQueued}
            remaining={snapshot.remaining}
            generating={generateUsernames.isPending}
            adding={addManual.isPending}
            checkingOne={checkOne.isPending}
            savingConfig={saveConfig.isPending}
            clearingQueue={clearWatch.isPending}
            onGenerate={handleGenerate}
            onCheckOne={handleCheckOne}
            onAddManual={handleAddManual}
            onSaveConfig={handleSaveConfig}
            onClearQueue={handleClearQueue}
          />
        </div>

        <div className="space-y-5 lg:col-span-7">
          <AvailableListCard
            available={snapshot.available}
            clearing={clearWatch.isPending}
            onClearAvailable={handleClearAvailable}
          />

          <LiveFeedCard
            running={snapshot.running}
            lastCheckedName={snapshot.lastCheckedName}
            lastCheckedResult={snapshot.lastCheckedResult}
            remaining={snapshot.remaining}
            queuePreview={snapshot.queuePreview}
            recentChecks={snapshot.recentChecks}
          />
        </div>
      </div>
    </div>
  )
}
