import { useEffect, useState } from 'react'
import { AlertCircleIcon, RotateCwIcon } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { PageHeader } from '@/components/commands/page-header'
import { SysinfoCards } from '@/components/ops/sysinfo-cards'
import { OpsStatusCards } from '@/components/ops/status-cards'
import { BackupCreateForm } from '@/components/ops/backup-create-form'
import { BackupsTable } from '@/components/ops/backups-table'
import { DebugPanel } from '@/components/ops/debug-panel'
import { useOpsStatus, useSysinfo } from '@/api/ops'
import { useDocumentHidden } from '@/hooks/use-document-hidden'
import { friendlyErrorMessage } from '@/lib/errors'

function formatUpdatedAgo(updatedAt: number, now: number): string {
  if (!updatedAt) return 'Live'
  const seconds = Math.max(0, Math.floor((now - updatedAt) / 1000))
  if (seconds < 60) return `Live · updated ${seconds}s ago`
  const minutes = Math.floor(seconds / 60)
  return `Live · updated ${minutes}m ago`
}

function StatusSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading operations status">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {Array.from({ length: 3 }, (_, index) => (
          <Skeleton key={index} className="h-[118px] rounded-[4px]" />
        ))}
      </div>
      <Skeleton className="h-10 w-40 rounded-[3px]" />
    </div>
  )
}

function OpsStatusSection({ status }: { status: ReturnType<typeof useOpsStatus> }) {
  if (status.isPending) return <StatusSkeleton />

  if (status.isError || !status.data) {
    return (
      <Alert variant="destructive">
        <AlertCircleIcon />
        <AlertTitle>Failed to load operations status</AlertTitle>
        <AlertDescription>
          {status.isError ? friendlyErrorMessage(status.error, 'No data returned.') : 'No data returned.'}
        </AlertDescription>
        <Button
          variant="outline"
          size="sm"
          className="mt-3"
          onClick={() => status.refetch()}
        >
          Retry
        </Button>
      </Alert>
    )
  }

  const backupItems = status.data.backups?.items ?? []

  return (
    <>
      <OpsStatusCards status={status.data} />

      <section
        aria-label="Backups"
        className="overflow-hidden rounded-[4px] border border-border bg-card shadow-xs"
      >
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-separator bg-secondary/40 px-4 py-3">
          <h2 className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-foreground">
            Backups
            <Badge variant="secondary" className="tabular-nums" aria-label={`${backupItems.length} backups`}>
              {backupItems.length}
            </Badge>
          </h2>
        </div>
        <div className="border-b border-separator px-4 py-3">
          <BackupCreateForm backupDir={status.data.backups?.dir} />
        </div>
        <BackupsTable items={backupItems} />
      </section>
    </>
  )
}

function UpdatedAgoLabel({ updatedAt }: { updatedAt: number }) {
  const hidden = useDocumentHidden()
  const [now, setNow] = useState(() => Date.now())
  const effectiveNow = Math.max(now, updatedAt)
  const overOneMinute = updatedAt > 0 && effectiveNow - updatedAt >= 60_000

  useEffect(() => {
    if (hidden || !updatedAt || overOneMinute) return
    const timer = window.setInterval(() => setNow(Date.now()), 1_000)
    return () => window.clearInterval(timer)
  }, [hidden, updatedAt, overOneMinute])

  return (
    <span
      className="inline-flex items-center gap-2 rounded-[3px] border border-separator bg-card px-2.5 py-1 font-mono text-xs font-medium text-muted-foreground tabular-nums"
      aria-live="off"
    >
      <span className="relative flex size-2" aria-hidden="true">
        <span className="absolute inline-flex size-full rounded-[1px] bg-success opacity-75 motion-safe:animate-ping" />
        <span className="relative inline-flex size-2 rounded-[1px] bg-success" />
      </span>
      {formatUpdatedAgo(updatedAt, effectiveNow)}
    </span>
  )
}

export function OpsPage() {
  const sysinfo = useSysinfo()
  const status = useOpsStatus()

  const lastUpdatedAt = Math.max(sysinfo.dataUpdatedAt, status.dataUpdatedAt)
  const isRefreshing = sysinfo.isFetching || status.isFetching

  function handleRefresh() {
    void Promise.all([sysinfo.refetch(), status.refetch()])
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Operations"
        description="Runtime health, storage, backups, and maintenance tools. Secrets are never shown here."
        actions={
          <>
            <UpdatedAgoLabel updatedAt={lastUpdatedAt} />
            <Button
              type="button"
              variant="outline"
              size="icon-sm"
              aria-label="Refresh operations data"
              disabled={isRefreshing}
              onClick={handleRefresh}
            >
              <RotateCwIcon aria-hidden="true" className={isRefreshing ? 'animate-spin' : undefined} />
            </Button>
          </>
        }
      />

      <SysinfoCards process={status.data?.process} />
      <OpsStatusSection status={status} />
      <DebugPanel />
    </div>
  )
}
