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
    <Card size="sm" role="region" aria-label="Storage breakdown">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <HardDriveIcon aria-hidden="true" className="size-3.5" />
          Storage breakdown
        </h2>
        <span className="font-mono text-xs font-medium tabular-nums">
          {formatBytes(totalBytes)} tracked
        </span>
      </div>

      <div
        className="flex h-2.5 w-full overflow-hidden rounded-full bg-default"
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
                  'h-full min-w-[2px] transition-all first:rounded-l-full last:rounded-r-full',
                  BUCKET_COLORS[index % BUCKET_COLORS.length],
                )}
              />
            )
          })}
      </div>

      <ul className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2 lg:grid-cols-3">
        {buckets.map((bucket, index) => {
          const pct = totalBytes > 0 ? (bucket.bytes / totalBytes) * 100 : 0
          return (
            <li
              key={bucket.key}
              className="flex items-center justify-between gap-2 text-xs"
            >
              <span className="flex min-w-0 items-center gap-2">
                <span
                  aria-hidden="true"
                  className={cn(
                    'size-2 shrink-0 rounded-full',
                    BUCKET_COLORS[index % BUCKET_COLORS.length],
                  )}
                />
                <span className="truncate text-foreground" title={bucket.label}>
                  {bucket.label}
                </span>
              </span>
              <span className="shrink-0 font-mono text-[11px] tabular-nums text-muted-foreground">
                <span className="font-medium text-foreground">{bucket.human}</span>{' '}
                ({pct.toFixed(1)}%)
              </span>
            </li>
          )
        })}
      </ul>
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
    <Card size="sm">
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
          <p className="text-xl font-semibold tabular-nums">{items.length}</p>
          <p className="text-xs text-muted-foreground">
            archives · {status.storage?.backups?.human ?? '0 B'} total
          </p>
          <p
            className="truncate font-mono text-[11px] text-muted-foreground"
            title={backups?.dir ?? ''}
          >
            {backups?.dir || '—'}
          </p>
        </CardShell>

        <CardShell label="Worker outputs" icon={FolderOpenIcon}>
          <p className="text-xl font-semibold tabular-nums">
            {status.storage?.workerOutputs?.human ?? '0 B'}
          </p>
          <p className="text-xs text-muted-foreground">
            temporary files produced by worker jobs.
          </p>
          <div className="flex justify-end border-t pt-2">
            <CleanupButton />
          </div>
        </CardShell>

        <CardShell label="Worker settings" icon={SlidersHorizontalIcon}>
          <dl className="space-y-1">
            {RELEVANT_SETTINGS.map((key) => (
              <div key={key} className="flex items-baseline justify-between gap-2">
                <dt className="truncate font-mono text-[11px] text-muted-foreground" title={key}>
                  {key}
                </dt>
                <dd className="truncate font-mono text-[11px] font-medium" title={settingValue(settings, key)}>
                  {settingValue(settings, key)}
                </dd>
              </div>
            ))}
          </dl>
        </CardShell>
      </section>

      <StorageBreakdownCard storage={status.storage} />
    </div>
  )
}
