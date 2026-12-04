import type { ReactNode } from 'react'
import { ArchiveIcon, FolderOpenIcon, HardDriveIcon, SlidersHorizontalIcon } from 'lucide-react'

import type { EnvSetting, OpsStatus, OpsStorageEntry } from '@/api/ops'
import { CleanupButton } from '@/components/ops/cleanup-button'
import { Card } from '@/components/ui/card'
import { formatBytes } from '@/lib/format'
import { cn } from '@/lib/utils'

const RELEVANT_SETTINGS = [
  'MAX_CONCURRENT_JOBS',
  'CLEANUP_AFTER_MS',
  'WORKER_ALLOW_PRIVATE_URLS',
  'LOW_MEMORY_MODE',
]

const STORAGE_LABELS: Record<string, string> = {
  backups: 'Backups',
  workerOutputs: 'Worker outputs',
  playwrightCache: 'Playwright cache',
  uploads: 'Uploads',
  recordings: 'Recordings',
  data: 'Data',
  nodeModules: 'Node modules',
}

const BUCKET_COLORS = [
  'bg-chart-1',
  'bg-chart-2',
  'bg-chart-3',
  'bg-chart-4',
  'bg-chart-5',
  'bg-success',
  'bg-warning',
]

function formatBucketLabel(key: string): string {
  if (STORAGE_LABELS[key]) return STORAGE_LABELS[key]
  return key
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .replace(/^\w/, (char) => char.toUpperCase())
}

interface StorageBucket {
  key: string
  label: string
  bytes: number
  human: string
}

function getStorageBuckets(storage: Record<string, OpsStorageEntry> | undefined): StorageBucket[] {
  if (!storage) return []
  return Object.entries(storage)
    .filter(([key, entry]) => {
      if (key === 'projectRoot') return false
      return entry !== null && typeof entry === 'object' && typeof entry.bytes === 'number' && Number.isFinite(entry.bytes)
    })
    .map(([key, entry]) => {
      const bytes = Math.max(0, entry.bytes ?? 0)
      return {
        key,
        label: formatBucketLabel(key),
        bytes,
        human: entry.human && entry.human.trim() !== '' ? entry.human : formatBytes(bytes),
      }
    })
    .sort((a, b) => b.bytes - a.bytes || a.label.localeCompare(b.label))
}

function StorageBreakdownCard({ storage }: { storage: Record<string, OpsStorageEntry> | undefined }) {
  const buckets = getStorageBuckets(storage)
  if (buckets.length === 0) return null

  const totalBytes = buckets.reduce((sum, bucket) => sum + bucket.bytes, 0)

  return (
    <Card size="sm" role="region" aria-label="Storage breakdown" className="gap-3 p-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
          <HardDriveIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />
          Storage breakdown
        </h2>
        <span className="rounded-[3px] border border-separator bg-secondary px-2 py-0.5 font-mono text-xs font-medium tabular-nums">
          {formatBytes(totalBytes)} tracked
        </span>
      </div>

      <div
        className="flex h-3 w-full overflow-hidden rounded-[3px] border border-separator bg-secondary"
        role="img"
        aria-label={`Storage distribution across ${buckets.length} buckets totaling ${formatBytes(totalBytes)}`}
      >
        {totalBytes > 0 &&
          buckets.map((bucket, index) => {
            if (bucket.bytes <= 0) return null
            const pct = (bucket.bytes / totalBytes) * 100
            return (
              <div
                key={bucket.key}
                style={{ width: `${pct}%` }}
                title={`${bucket.label}: ${bucket.human} (${pct.toFixed(1)}%)`}
                className={cn(
                  'h-full min-w-[3px] border-r border-card/60 transition-[width] last:border-r-0',
                  BUCKET_COLORS[index % BUCKET_COLORS.length],
                )}
              />
            )
          })}
      </div>

      <div className="overflow-x-auto rounded-[4px] border border-separator">
        <table className="w-full border-collapse text-xs">
          <thead>
            <tr className="border-b border-separator bg-secondary/50 text-xs font-semibold text-muted-foreground">
              <th scope="col" className="px-3 py-1.5 text-left">
                Storage bucket
              </th>
              <th scope="col" className="px-3 py-1.5 text-right">
                Size
              </th>
              <th scope="col" className="hidden px-3 py-1.5 text-right sm:table-cell">
                Share
              </th>
              <th scope="col" className="px-3 py-1.5 text-right">
                Status
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-separator font-mono tabular-nums">
            {buckets.map((bucket, index) => {
              const pct = totalBytes > 0 ? (bucket.bytes / totalBytes) * 100 : 0
              const hasData = bucket.bytes > 0
              return (
                <tr key={bucket.key} className="hover:bg-secondary/30">
                  <td className="px-3 py-1.5">
                    <span className="flex min-w-0 items-center gap-2 font-sans">
                      <span
                        aria-hidden="true"
                        className={cn(
                          'size-2.5 shrink-0 rounded-[1px] border border-border/20',
                          BUCKET_COLORS[index % BUCKET_COLORS.length],
                        )}
                      />
                      <span className="truncate font-medium text-foreground" title={bucket.label}>
                        {bucket.label}
                      </span>
                    </span>
                  </td>
                  <td className="px-3 py-1.5 text-right font-semibold text-foreground">
                    {bucket.human}
                  </td>
                  <td className="hidden px-3 py-1.5 text-right text-muted-foreground sm:table-cell">
                    {pct.toFixed(1)}%
                  </td>
                  <td className="px-3 py-1.5 text-right">
                    <span
                      className={cn(
                        'inline-block rounded-[3px] border px-1.5 py-0.5 font-sans text-xs font-medium',
                        hasData
                          ? 'border-transparent bg-success text-success-foreground'
                          : 'border-separator bg-secondary text-muted-foreground',
                      )}
                    >
                      {hasData ? 'OK' : 'Empty'}
                    </span>
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </Card>
  )
}

function settingValue(settings: EnvSetting[] | undefined, key: string): string {
  const found = settings?.find((entry) => entry.key === key)
  return found && found.value !== '' ? found.value : '—'
}

function CardShell({
  label,
  icon: Icon,
  children,
}: {
  label: string
  icon: typeof ArchiveIcon
  children: ReactNode
}) {
  return (
    <Card size="sm" className="min-w-0 gap-2.5 overflow-hidden p-3.5">
      <h2 className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Icon aria-hidden="true" className="size-3.5" />
        {label}
      </h2>
      {children}
    </Card>
  )
}

export function OpsStatusCards({ status }: { status: OpsStatus }) {
  const backups = status.backups
  const items = backups?.items ?? []
  const settings = status.env?.settings

  return (
    <div className="space-y-4">
      <section aria-label="Operations status" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        <CardShell label="Backups" icon={ArchiveIcon}>
          <p className="font-mono text-2xl font-bold tracking-tight tabular-nums">{items.length}</p>
          <p className="text-xs font-medium text-muted-foreground">
            archives · <span className="font-mono text-foreground">{status.storage?.backups?.human ?? '0 B'}</span> total
          </p>
          <p
            className="truncate rounded-[3px] border border-separator bg-secondary/40 px-2 py-1 font-mono text-xs text-foreground"
            title={backups?.dir ?? ''}
          >
            {backups?.dir || '—'}
          </p>
        </CardShell>

        <CardShell label="Worker outputs" icon={FolderOpenIcon}>
          <p className="font-mono text-2xl font-bold tracking-tight tabular-nums">
            {status.storage?.workerOutputs?.human ?? '0 B'}
          </p>
          <p className="text-xs text-muted-foreground">
            temporary files produced by worker jobs.
          </p>
          <div className="flex justify-end border-t border-separator pt-2.5">
            <CleanupButton />
          </div>
        </CardShell>

        <CardShell label="Worker settings" icon={SlidersHorizontalIcon}>
          <dl className="divide-y divide-separator rounded-[3px] border border-separator bg-secondary/40">
            {RELEVANT_SETTINGS.map((key) => {
              const val = settingValue(settings, key)
              const isSet = val !== '—'
              return (
                <div key={key} className="flex items-center justify-between gap-2 px-2.5 py-1.5">
                  <dt className="truncate font-mono text-xs text-muted-foreground" title={key}>
                    {key}
                  </dt>
                  <dd className="flex shrink-0 items-center gap-1.5 font-mono text-xs font-semibold" title={val}>
                    <span className="max-w-[100px] truncate text-foreground">{val}</span>
                    <span
                      className={cn(
                        'rounded-[3px] border px-1.5 py-px font-sans text-xs font-medium',
                        isSet
                          ? 'border-border/25 bg-primary text-primary-foreground'
                          : 'border-separator bg-card text-muted-foreground',
                      )}
                    >
                      {isSet ? 'Set' : 'Default'}
                    </span>
                  </dd>
                </div>
              )
            })}
          </dl>
        </CardShell>
      </section>

      <StorageBreakdownCard storage={status.storage} />
    </div>
  )
}
