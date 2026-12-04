import { useState } from 'react'
import {
  AtSignIcon,
  CrosshairIcon,
  PencilLineIcon,
  Trash2Icon,
  TriangleAlertIcon,
} from 'lucide-react'
import { toast } from '@heroui/react'

import { useSession } from '@/api/session'
import {
  useClearSnipeLogs,
  useSaveSniperConfig,
  useSniper,
  useTestSniperWebhook,
} from '@/api/sniper'
import { ErrorState } from '@/components/commands/list-states'
import { PageHeader } from '@/components/commands/page-header'
import { SniperFeedCard } from '@/components/sniper/sniper-feed-card'
import { SniperSettingsCard } from '@/components/sniper/sniper-settings-card'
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
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { StatusPill } from '@/components/ui/status-badge'
import { Switch } from '@/components/ui/switch'
import { useLiveStreamState } from '@/hooks/use-live-events'
import { friendlyErrorMessage } from '@/lib/errors'
import { formatNumber } from '@/lib/format'

function SniperSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading Message Sniper">
      <PageHeader
        title="Message Sniper"
        description="Capture deleted messages, edits, and ghost pings in real time."
      />
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, index) => (
          <Skeleton key={index} className="h-24 w-full rounded-[4px]" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <Skeleton className="h-80 w-full rounded-[4px] lg:col-span-8" />
        <Skeleton className="h-80 w-full rounded-[4px] lg:col-span-4" />
      </div>
    </div>
  )
}

export function SniperPage() {
  const { data: session } = useSession()
  const activeAccount = session?.status === 'authenticated' ? session.data.activeAccount : null
  const streamState = useLiveStreamState()
  const isSseLive = streamState === 'live'

  const sniperQuery = useSniper(activeAccount)
  const saveConfig = useSaveSniperConfig(activeAccount)
  const clearLogs = useClearSnipeLogs(activeAccount)
  const testWebhook = useTestSniperWebhook(activeAccount)
  const [clearingId, setClearingId] = useState<string | null>(null)

  if (sniperQuery.isPending) {
    return <SniperSkeleton />
  }

  if (sniperQuery.isError || !sniperQuery.data) {
    return (
      <div className="space-y-5">
        <PageHeader
          title="Message Sniper"
          description="Capture deleted messages, edits, and ghost pings in real time."
        />
        <ErrorState
          error={sniperQuery.error}
          onRetry={() => void sniperQuery.refetch()}
        />
      </div>
    )
  }

  const { config, logs, stats, guilds } = sniperQuery.data

  const settingsKey = [
    activeAccount ?? 'none',
    config.trackDeletes,
    config.trackEdits,
    config.trackGhostPings,
    config.trackDms,
    config.trackGuilds,
    config.ignoreBots,
    config.ignoreSelf,
    config.maxLogs,
    config.guildIds.join(','),
    config.channelIds.join(','),
    config.webhookEnabled,
    config.useDefaultWebhook,
    config.hasCustomWebhook,
    config.webhookPreview,
  ].join('|')

  const handleToggleEnabled = (checked: boolean) => {
    saveConfig.mutate(
      { enabled: checked },
      {
        onSuccess: () => {
          toast.success(checked ? 'Message Sniper enabled' : 'Message Sniper paused')
        },
        onError: (cause) => {
          toast.danger(friendlyErrorMessage(cause, 'Could not update Message Sniper state.'))
        },
      },
    )
  }

  const handleSaveSettings = (patch: Parameters<typeof saveConfig.mutate>[0]) => {
    saveConfig.mutate(patch, {
      onSuccess: () => {
        toast.success('Sniper settings saved')
      },
      onError: (cause) => {
        toast.danger(friendlyErrorMessage(cause, 'Could not save sniper settings.'))
      },
    })
  }

  const handleDeleteEntry = (id: string) => {
    setClearingId(id)
    clearLogs.mutate(
      { id },
      {
        onSettled: () => setClearingId(null),
        onSuccess: () => toast.success('Captured entry removed'),
        onError: (cause) => {
          toast.danger(friendlyErrorMessage(cause, 'Could not remove entry.'))
        },
      },
    )
  }

  const handleClearAll = () => {
    clearLogs.mutate(
      { clearAll: true },
      {
        onSuccess: () => toast.success('All snipe logs cleared'),
        onError: (cause) => {
          toast.danger(friendlyErrorMessage(cause, 'Could not clear snipe logs.'))
        },
      },
    )
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Message Sniper"
        description="Capture deleted messages, edits, and ghost pings in real time."
        actions={
          <>
            <StatusPill
              tone={isSseLive ? 'online' : 'offline'}
              pulse={isSseLive}
              label={isSseLive ? 'SSE Live' : 'Polling'}
            />

            <div className="inline-flex items-center gap-2 rounded-[3px] border border-border bg-card px-2.5 py-1.5">
              <Switch
                size="sm"
                checked={config.enabled}
                disabled={saveConfig.isPending}
                onCheckedChange={handleToggleEnabled}
                aria-label="Enable Message Sniper"
              />
              <span className="text-xs font-medium text-foreground">
                {config.enabled ? 'Enabled' : 'Paused'}
              </span>
            </div>

            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={clearLogs.isPending || logs.length === 0}
                >
                  <Trash2Icon aria-hidden="true" className="size-3.5" />
                  Clear logs
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent size="sm">
                <AlertDialogHeader>
                  <AlertDialogMedia>
                    <TriangleAlertIcon aria-hidden="true" />
                  </AlertDialogMedia>
                  <AlertDialogTitle>Clear all snipe logs?</AlertDialogTitle>
                  <AlertDialogDescription>
                    All {logs.length} captured {logs.length === 1 ? 'message' : 'messages'} will be
                    removed permanently. This action cannot be undone.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    variant="destructive"
                    disabled={clearLogs.isPending}
                    onClick={handleClearAll}
                  >
                    Clear all
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </>
        }
      />

      <Card className="gap-0 overflow-hidden p-0">
        <div className="grid grid-cols-2 lg:grid-cols-4 [&>*]:border-separator [&>*:nth-child(even)]:border-l [&>*:nth-child(n+3)]:border-t lg:[&>*:nth-child(n+3)]:border-t-0 lg:[&>*:not(:first-child)]:border-l">
          <div className="flex flex-col justify-between gap-1.5 px-4 py-3.5">
            <div className="flex items-center gap-1.5">
              <CrosshairIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              <span className="text-xs leading-snug font-medium text-muted-foreground">
                Total captured
              </span>
            </div>
            <div className="font-mono text-xl font-bold leading-none tracking-tight tabular-nums text-foreground">
              {formatNumber(stats.total)}
            </div>
            <p className="font-mono text-xs leading-snug tabular-nums text-muted-foreground">
              {formatNumber(stats.cachedMessages)} cached
            </p>
          </div>

          <div className="flex flex-col justify-between gap-1.5 px-4 py-3.5">
            <div className="flex items-center gap-1.5">
              <Trash2Icon aria-hidden="true" className="size-4 shrink-0 text-destructive" />
              <span className="text-xs leading-snug font-medium text-muted-foreground">Deleted</span>
            </div>
            <div className="font-mono text-xl font-bold leading-none tracking-tight tabular-nums text-foreground">
              {formatNumber(stats.deletes)}
            </div>
            <p className="text-xs leading-snug text-muted-foreground">Removed messages</p>
          </div>

          <div className="flex flex-col justify-between gap-1.5 px-4 py-3.5">
            <div className="flex items-center gap-1.5">
              <PencilLineIcon aria-hidden="true" className="size-4 shrink-0 text-warning" />
              <span className="text-xs leading-snug font-medium text-muted-foreground">Edited</span>
            </div>
            <div className="font-mono text-xl font-bold leading-none tracking-tight tabular-nums text-foreground">
              {formatNumber(stats.edits)}
            </div>
            <p className="text-xs leading-snug text-muted-foreground">Before &amp; after diffs</p>
          </div>

          <div className="flex flex-col justify-between gap-1.5 px-4 py-3.5">
            <div className="flex items-center gap-1.5">
              <AtSignIcon aria-hidden="true" className="size-4 shrink-0 text-info" />
              <span className="text-xs leading-snug font-medium text-muted-foreground">
                Ghost pings
              </span>
            </div>
            <div className="font-mono text-xl font-bold leading-none tracking-tight tabular-nums text-foreground">
              {formatNumber(stats.ghostPings)}
            </div>
            <p className="text-xs leading-snug text-muted-foreground">Deleted mentions</p>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
        <div className="min-w-0 lg:col-span-7">
          <SniperFeedCard
            logs={logs}
            sniperEnabled={config.enabled}
            clearingId={clearingId}
            busy={clearLogs.isPending}
            onDeleteEntry={handleDeleteEntry}
          />
        </div>
        <div className="min-w-0 lg:sticky lg:top-16 lg:col-span-5">
          <SniperSettingsCard
            key={settingsKey}
            config={config}
            guilds={guilds}
            saving={saveConfig.isPending}
            testingWebhook={testWebhook.isPending}
            onSave={handleSaveSettings}
            onTestWebhook={() =>
              testWebhook.mutate(undefined, {
                onSuccess: (result) => {
                  if (result.delivered) toast.success(result.message)
                  else toast.danger(result.message || 'Webhook test failed.')
                },
                onError: (cause) => {
                  toast.danger(friendlyErrorMessage(cause, 'Could not send the test message.'))
                },
              })
            }
          />
        </div>
      </div>
    </div>
  )
}
