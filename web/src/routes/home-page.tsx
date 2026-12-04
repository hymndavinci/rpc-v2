import { AccountsMatrixCard } from '@/components/home/accounts-matrix-card'
import { BotMonitor } from '@/components/home/bot-monitor'
import { KpiGrid } from '@/components/home/kpi-grid'
import { LiveControlsStrip } from '@/components/home/live-controls-strip'
import { LiveLogsPanel } from '@/components/home/live-logs-panel'
import { StatusSettingsCard } from '@/components/home/status-settings-card'
import { UptimeMonitorsCard } from '@/components/home/uptime-monitors-card'
import { StatusPill, type StatusTone } from '@/components/ui/status-badge'
import { useSession } from '@/api/session'
import { useDocumentHidden } from '@/hooks/use-document-hidden'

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
  const healthTone: StatusTone =
    readyCount === totalAccounts ? 'online' : readyCount > 0 ? 'idle' : 'dnd'

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-separator pb-4">
        <div className="min-w-0">
          <h1 className="font-heading text-2xl font-semibold tracking-tight text-foreground sm:text-[26px]">
            Welcome back,{' '}
            {username ? (
              <span>{username}</span>
            ) : (
              <span
                aria-hidden="true"
                className="inline-block h-7 w-28 animate-pulse rounded-[3px] bg-secondary align-middle"
              />
            )}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Selfbot status and live activity.
          </p>
        </div>

        {totalAccounts > 0 && (
          <StatusPill
            tone={healthTone}
            label={`${readyCount}/${totalAccounts} ready`}
            className="tabular-nums"
          />
        )}
      </header>

      <KpiGrid />

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
        <div className="flex flex-col gap-5 lg:col-span-7">
          <LiveControlsStrip activeAccount={activeAccount} hidden={hidden} />
          <BotMonitor accountKey={activeAccount} />
        </div>
        <div className="flex flex-col gap-5 lg:col-span-5">
          <StatusSettingsCard />
          <LiveLogsPanel />
        </div>
      </div>

      <div className="w-full">
        <AccountsMatrixCard />
      </div>

      <div className="w-full">
        <UptimeMonitorsCard />
      </div>
    </div>
  )
}
