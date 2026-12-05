import { ArrowLeftIcon, LoaderCircleIcon, SquareIcon, TriangleAlertIcon } from 'lucide-react'

import type { ClonerOptions, ClonerStatusData, DryRunResult } from '@/api/cloner'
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
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { ScrollArea } from '@/components/ui/scroll-area'
import { useLogAutoScroll } from '@/hooks/use-log-autoscroll'

interface StatChip {
  label: string
  value: number | undefined
}

function StatsRow({ stats }: { stats: ClonerStatusData['stats'] }) {
  const chips: StatChip[] = [
    { label: 'Roles created', value: stats?.rolesCreated },
    { label: 'Categories created', value: stats?.categoriesCreated },
    { label: 'Channels created', value: stats?.channelsCreated },
    { label: 'Emojis created', value: stats?.emojisCreated },
    { label: 'Failed', value: stats?.failed },
  ]

  return (
    <ul className="flex flex-wrap gap-2" aria-label="Clone statistics">
      {chips.map((chip) => (
        <li key={chip.label}>
          <Badge variant={chip.label === 'Failed' && (chip.value ?? 0) > 0 ? 'destructive' : 'secondary'}>
            {chip.value ?? 0} {chip.label.toLowerCase()}
          </Badge>
        </li>
      ))}
    </ul>
  )
}

function inferCurrentPhase(logs: string[], isRunning: boolean, finished: boolean): string {
  for (let i = logs.length - 1; i >= 0; i -= 1) {
    const line = logs[i]
    if (line.includes('Cloning completed')) return 'Completed'
    if (line.includes('Cloning stopped')) return 'Stopped'
    if (line.includes('Cloning failed')) return 'Failed'
    if (line.includes('Updating server info') || line.includes('Server info updated')) {
      return 'Updating server info'
    }
    if (line.includes('Cloning emojis') || line.includes('Created emoji:')) return 'Cloning emojis'
    if (line.includes('Cloning channels') || line.includes('Created channel:')) return 'Cloning channels'
    if (line.includes('Cloning categories') || line.includes('Created category:')) return 'Cloning categories'
    if (line.includes('Cloning roles') || line.includes('Created role:')) return 'Cloning roles'
    if (
      line.includes('Cleaning target server') ||
      line.includes('Deleted ') ||
      line.includes('Cleanup step finished')
    ) {
      return 'Cleaning target server'
    }
    if (line.includes('Starting cloning process')) return 'Starting clone'
  }
  if (finished) return 'Finished'
  if (isRunning) return 'Running'
  return 'Ready'
}

function getDestructiveSummary(options?: ClonerOptions, preview?: DryRunResult | null): string[] {
  if (!options) return []
  const items: string[] = []
  if (options.deleteRoles) {
    const count = preview?.willDelete.roles
    items.push(count !== undefined ? `Delete existing roles (${count})` : 'Delete existing roles')
  }
  if (options.deleteChannels) {
    const count = preview?.willDelete.channels
    items.push(count !== undefined ? `Delete existing channels (${count})` : 'Delete existing channels')
  }
  if (options.deleteEmojis) {
    const count = preview?.willDelete.emojis
    items.push(count !== undefined ? `Delete existing emojis (${count})` : 'Delete existing emojis')
  }
  return items
}

function StartConfirmButton({
  label,
  targetName,
  destructiveActions,
  disabled,
  pending,
  onConfirm,
}: {
  label: string
  targetName: string
  destructiveActions: string[]
  disabled: boolean
  pending: boolean
  onConfirm: () => void
}) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button size="sm" variant="destructive" disabled={disabled || pending}>
          {pending && <LoaderCircleIcon aria-hidden="true" className="animate-spin" />}
          {label}
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogMedia>
            <TriangleAlertIcon aria-hidden="true" className="text-danger" />
          </AlertDialogMedia>
          <AlertDialogTitle>Start cloning onto {targetName}?</AlertDialogTitle>
          <AlertDialogDescription>
            This modifies <strong className="font-medium text-foreground">{targetName}</strong>{' '}
            immediately and cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>

        {destructiveActions.length > 0 ? (
          <div className="rounded-[3px] border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-xs">
            <p className="font-semibold text-destructive">
              Destructive actions enabled:
            </p>
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-foreground">
              {destructiveActions.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        ) : (
          <p className="text-xs text-muted-foreground">
            No cleanup deletions are enabled; existing roles, channels, and emojis will be kept.
          </p>
        )}

        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onConfirm} disabled={pending}>
            {pending ? 'Starting…' : 'Confirm & start cloning'}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

interface ClonerRunPanelProps {
  status: ClonerStatusData
  /** True from the moment a start was accepted until the run finishes. */
  started: boolean
  /** True once a post-start poll reported the process as idle. */
  finished?: boolean
  preview?: DryRunResult | null
  options?: ClonerOptions
  targetName?: string
  onBackToPreview?: () => void
  onStart: () => void
  startPending: boolean
  onStop: () => void
  stopPending: boolean
  onNewClone?: () => void
}

/**
 * Step 4 output: live progress bar & logs while the clone runs, final stats,
 * destructive Start/Stop confirmations, and navigation back to preview or reset.
 */
export function ClonerRunPanel({
  status,
  started,
  finished = false,
  preview = null,
  options,
  targetName,
  onBackToPreview,
  onStart,
  startPending,
  onStop,
  stopPending,
  onNewClone,
}: ClonerRunPanelProps) {
  const logCount = status.logs.length
  const bottomRef = useLogAutoScroll(logCount)

  const resolvedTargetName = targetName || preview?.target.name || 'the target server'
  const destructiveActions = getDestructiveSummary(options, preview)
  const canStart = Boolean(preview)

  const serverInfoPlanned = options?.updateInfo ? 1 : 0
  const serverInfoDone =
    serverInfoPlanned > 0 && status.logs.some((line) => line.includes('Server info updated'))
      ? 1
      : 0

  const totalPlanned = preview
    ? preview.willClone.roles +
      preview.willClone.channels +
      preview.willClone.emojis +
      serverInfoPlanned
    : 0

  const completed =
    (status.stats?.rolesCreated ?? 0) +
    (status.stats?.categoriesCreated ?? 0) +
    (status.stats?.channelsCreated ?? 0) +
    (status.stats?.emojisCreated ?? 0) +
    serverInfoDone

  const clampedCompleted = totalPlanned > 0 ? Math.min(completed, totalPlanned) : completed
  const percent =
    totalPlanned > 0
      ? finished && !status.isRunning
        ? 100
        : Math.min(100, Math.round((clampedCompleted / totalPlanned) * 100))
      : null

  const currentPhase = inferCurrentPhase(status.logs, status.isRunning, finished)
  const showProgress = started || status.isRunning || finished

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          Clone progress
          {status.isRunning ? (
            <Badge>
              <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
              Running
            </Badge>
          ) : finished ? (
            <Badge variant="secondary">Finished</Badge>
          ) : started ? (
            <Badge variant="outline">Starting…</Badge>
          ) : (
            <Badge variant="outline">Not started</Badge>
          )}
        </CardTitle>
        <CardDescription>
          Progress is polled every 2 seconds while the clone is running.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {showProgress && (
          <div className="space-y-2 rounded-[3px] border border-separator bg-secondary/40 px-3.5 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-foreground">
                {currentPhase}
              </span>
              <span className="font-mono font-semibold tabular-nums text-foreground">
                {totalPlanned > 0 && percent !== null
                  ? `${clampedCompleted} / ${totalPlanned} (${percent}%)`
                  : `${completed} item${completed === 1 ? '' : 's'} created`}
              </span>
            </div>
            <Progress
              value={totalPlanned > 0 ? percent : status.isRunning ? null : 100}
              aria-label="Server clone progress"
            />
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <StatsRow stats={status.stats} />
          {status.isRunning ? (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button size="sm" variant="destructive" disabled={stopPending}>
                  {stopPending ? (
                    <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
                  ) : (
                    <SquareIcon aria-hidden="true" />
                  )}
                  Stop
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent size="sm">
                <AlertDialogHeader>
                  <AlertDialogMedia>
                    <TriangleAlertIcon aria-hidden="true" />
                  </AlertDialogMedia>
                  <AlertDialogTitle>Stop the cloning process?</AlertDialogTitle>
                  <AlertDialogDescription>
                    The run halts after the current step. Content already created stays on the
                    target server.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction variant="destructive" onClick={onStop} disabled={stopPending}>
                    Stop cloning
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          ) : finished ? (
            <div className="flex flex-wrap items-center gap-2">
              {onBackToPreview && !started && (
                <Button type="button" size="sm" variant="outline" onClick={onBackToPreview}>
                  <ArrowLeftIcon aria-hidden="true" />
                  Back to preview
                </Button>
              )}
              {onNewClone && (
                <Button type="button" size="sm" variant="outline" onClick={onNewClone}>
                  Start new clone
                </Button>
              )}
              {canStart && (
                <StartConfirmButton
                  label="Run again"
                  targetName={resolvedTargetName}
                  destructiveActions={destructiveActions}
                  disabled={false}
                  pending={startPending}
                  onConfirm={onStart}
                />
              )}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              {!started && onBackToPreview && (
                <Button type="button" size="sm" variant="outline" onClick={onBackToPreview}>
                  <ArrowLeftIcon aria-hidden="true" />
                  Back to preview
                </Button>
              )}
              {!started && !onBackToPreview && onNewClone && (
                <Button type="button" size="sm" variant="outline" onClick={onNewClone}>
                  Start new clone
                </Button>
              )}
              <StartConfirmButton
                label="Start cloning"
                targetName={resolvedTargetName}
                destructiveActions={destructiveActions}
                disabled={started || !canStart}
                pending={startPending}
                onConfirm={onStart}
              />
            </div>
          )}
        </div>

        <ScrollArea
          className="h-64 rounded-[3px] border border-separator bg-secondary/40"
          aria-label="Clone log output"
        >
          <div className="p-3 font-mono text-xs leading-relaxed">
            {logCount === 0 ? (
              <p className="font-sans text-muted-foreground">
                No activity yet. Start the clone to stream logs here.
              </p>
            ) : (
              status.logs.map((line, index) => (
                <p key={`${index}-${line}`} className="wrap-anywhere whitespace-pre-wrap">
                  {line}
                </p>
              ))
            )}
            <div ref={bottomRef} aria-hidden="true" />
          </div>
        </ScrollArea>
      </CardContent>
    </Card>
  )
}
