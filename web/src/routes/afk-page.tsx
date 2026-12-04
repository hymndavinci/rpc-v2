import { useSession } from '@/api/session'
import { ErrorState } from '@/components/commands/list-states'
import { PageHeader } from '@/components/commands/page-header'
import { AfkLogsPanel } from '@/components/afk/afk-logs-panel'
import { AfkSettingsCard } from '@/components/afk/afk-settings-card'
import {
  useAfkLogs,
  useAfkSettings,
  useClearAfkLogs,
  useSaveAfk,
} from '@/components/afk/use-afk'
import { useDocumentHidden } from '@/hooks/use-document-hidden'
import { Skeleton } from '@/components/ui/skeleton'

export function AfkPage() {
  const { data: session } = useSession()
  const activeAccount = session?.status === 'authenticated' ? session.data.activeAccount : null
  const hidden = useDocumentHidden()
  const settingsQuery = useAfkSettings()
  const logsQuery = useAfkLogs(hidden)
  const saveMutation = useSaveAfk()
  const clearMutation = useClearAfkLogs()

  if (settingsQuery.isPending) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading AFK settings">
        <PageHeader title="AFK" />
        <Skeleton className="h-64 w-full rounded-[4px] border border-separator" />
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="AFK"
        description="Auto-reply when someone mentions you while you are away."
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:sticky top-16 lg:self-start">
          {settingsQuery.isError ? (
            // Settings and logs are independent queries: a settings failure
            // must not hide the mention log.
            <ErrorState
              error={settingsQuery.error}
              onRetry={() => void settingsQuery.refetch()}
            />
          ) : settingsQuery.data ? (
            <AfkSettingsCard
              key={activeAccount ?? 'none'}
              settings={settingsQuery.data}
              saving={saveMutation.isPending}
              onSave={(next) => saveMutation.mutate(next)}
            />
          ) : null}
        </div>

        <div className="lg:col-span-2">
          <AfkLogsPanel
            logs={logsQuery.data ?? []}
            isLoading={logsQuery.isPending}
            error={logsQuery.isError ? logsQuery.error : undefined}
            onRetry={() => void logsQuery.refetch()}
            pending={clearMutation.isPending}
            onClearAll={() => clearMutation.mutate({ clearAll: true })}
            onRemove={(logId) => clearMutation.mutate({ logId })}
          />
        </div>
      </div>
    </div>
  )
}
