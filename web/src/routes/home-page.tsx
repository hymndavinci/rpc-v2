import { Chip } from '@heroui/react'

import { BotMonitor } from '@/components/home/bot-monitor'
import { KpiGrid } from '@/components/home/kpi-grid'
import { LiveControlsStrip } from '@/components/home/live-controls-strip'
import { LiveLogsPanel } from '@/components/home/live-logs-panel'
import { StatusSettingsCard } from '@/components/home/status-settings-card'
import { UptimeMonitorsCard } from '@/components/home/uptime-monitors-card'
import { useSession } from '@/api/session'
import { useDocumentHidden } from '@/hooks/use-document-hidden'
import { cn } from '@/lib/utils'

export function HomePage() {
  const { data: session } = useSession()
  const hidden = useDocumentHidden()
  const sessionData = session && session.status === 'authenticated' ? session.data : null
  const username = sessionData?.username ?? null
  const activeAccount = sessionData?.activeAccount ?? null
  const accounts = sessionData?.accounts ?? []
  const readyCount = accounts.filter(
    (account) => (account as { ready?: boolean }).ready !== false,
  ).length
  const totalAccounts = accounts.length
  const healthColor =
    readyCount === totalAccounts ? 'success' : readyCount > 0 ? 'warning' : 'danger'
  const healthDotClass =
    readyCount === totalAccounts
      ? 'bg-status-online'
      : readyCount > 0
        ? 'bg-status-idle'
        : 'bg-danger'

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-mono text-xs font-medium uppercase tracking-widest text-muted-foreground">
            Overview
          </p>
          <h1 className="mt-1 text-xl font-semibold tracking-tight">
            Welcome back,{' '}
            {username ? (
              username
            ) : (
              <span
                aria-hidden="true"
                className="inline-block h-6 w-24 animate-pulse rounded-md bg-default align-middle"
              />
            )}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Selfbot operational metrics and live telemetry.
          </p>
        </div>

        {totalAccounts > 0 && (
          <Chip color={healthColor} variant="soft" size="sm" className="gap-1.5">
            <span aria-hidden="true" className={cn('size-2 rounded-full', healthDotClass)} />
            {readyCount}/{totalAccounts} {totalAccounts === 1 ? 'account' : 'accounts'} ready
          </Chip>
        )}
      </header>

      <KpiGrid />

      <LiveControlsStrip activeAccount={activeAccount} hidden={hidden} />

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3 lg:items-stretch">
        <div className="flex flex-col lg:col-span-2">
          <BotMonitor accountKey={activeAccount} />
        </div>
        <div className="flex flex-col">
          <LiveLogsPanel />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <UptimeMonitorsCard />
        </div>
        <StatusSettingsCard />
      </div>
    </div>
  )
}
