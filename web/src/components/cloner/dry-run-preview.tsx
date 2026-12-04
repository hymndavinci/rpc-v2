import { ArrowRightIcon, CopyIcon, HashIcon, ServerIcon, Trash2Icon, TriangleAlertIcon } from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

import type { ClonerCounts, ClonerOptions, DryRunResult } from '@/api/cloner'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/utils'

const COUNT_LABELS: Array<{ key: keyof ClonerCounts; label: string }> = [
  { key: 'roles', label: 'Roles' },
  { key: 'channels', label: 'Channels' },
  { key: 'emojis', label: 'Emojis' },
]

function CountRow({ label, count }: { label: string; count: number }) {
  return (
    <li className="flex items-center justify-between gap-2 text-sm">
      <span className="text-muted-foreground">{label}</span>
      <Badge variant={count > 0 ? 'secondary' : 'outline'} aria-label={`${count} ${label.toLowerCase()}`}>
        {count}
      </Badge>
    </li>
  )
}

function CountGroup({
  title,
  icon: Icon,
  counts,
  tone,
}: {
  title: string
  icon: LucideIcon
  counts: ClonerCounts
  tone?: 'danger'
}) {
  const total = counts.roles + counts.channels + counts.emojis
  return (
    <div
      className={cn(
        'rounded-[3px] border border-separator bg-secondary/40 p-3.5',
        total === 0 && 'opacity-60',
        tone === 'danger' && total > 0 && 'border-destructive/40 bg-destructive/5',
      )}
    >
      <h2
        className={cn(
          'mb-2 flex items-center gap-1.5 text-xs font-semibold',
          tone === 'danger' && total > 0 ? 'text-destructive' : 'text-muted-foreground',
        )}
      >
        <Icon aria-hidden="true" className="size-3.5" />
        {title}
      </h2>
      <ul className="space-y-1.5">
        {COUNT_LABELS.map(({ key, label }) => (
          <CountRow key={key} label={label} count={counts[key]} />
        ))}
      </ul>
    </div>
  )
}

interface DryRunPreviewProps {
  result: DryRunResult
  options?: ClonerOptions
}

/** Grouped impact preview returned by POST /api/cloner/dry-run. */
export function DryRunPreview({ result, options }: DryRunPreviewProps) {
  const updateInfo = options?.updateInfo === true
  const nothingToDo =
    result.willClone.roles + result.willClone.channels + result.willClone.emojis === 0 &&
    !updateInfo

  const diffRows = [
    {
      label: 'Roles',
      targetNow: result.target.rolesCount,
      willDelete: result.willDelete.roles,
      willCopy: result.willClone.roles,
    },
    {
      label: 'Channels',
      targetNow: result.target.channelsCount,
      willDelete: result.willDelete.channels,
      willCopy: result.willClone.channels,
    },
    {
      label: 'Emojis',
      targetNow: result.target.emojisCount,
      willDelete: result.willDelete.emojis,
      willCopy: result.willClone.emojis,
    },
  ]

  return (
    <div className="space-y-4">
      <p
        className="flex flex-wrap items-center gap-2 rounded-[3px] border border-separator bg-secondary/40 px-3 py-2 text-sm"
        aria-live="polite"
      >
        <span className="inline-flex items-center gap-1.5 font-bold">
          <ServerIcon aria-hidden="true" className="size-4 text-muted-foreground" />
          {result.source.name}
        </span>
        <ArrowRightIcon aria-hidden="true" className="size-4 text-foreground" />
        <span className="inline-flex items-center gap-1.5 font-bold">
          <ServerIcon aria-hidden="true" className="size-4 text-muted-foreground" />
          {result.target.name}
        </span>
        <span className="font-mono text-xs text-muted-foreground tabular-nums">
          Source: {result.source.rolesCount} roles · {result.source.channelsCount} channels ·{' '}
          {result.source.emojisCount} emojis
        </span>
      </p>

      {nothingToDo && (
        <Alert>
          <TriangleAlertIcon aria-hidden="true" />
          <AlertTitle>Nothing to clone</AlertTitle>
          <AlertDescription>
            Every copy option is off — enable at least one copy action or server info update in the
            previous step.
          </AlertDescription>
        </Alert>
      )}

      <div className="overflow-x-auto rounded-[4px] border border-separator bg-card">
        <table className="w-full border-collapse text-sm" aria-label="Before and after impact diff">
          <thead>
            <tr className="border-b border-separator bg-secondary/50 text-xs font-semibold text-muted-foreground">
              <th scope="col" className="px-3 py-2 text-left">
                Resource
              </th>
              <th scope="col" className="px-3 py-2 text-right">
                Target now
              </th>
              <th scope="col" className="px-3 py-2 text-right">
                Delete
              </th>
              <th scope="col" className="px-3 py-2 text-right">
                Copy
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border/30 tabular-nums">
            {diffRows.map((row) => (
              <tr key={row.label}>
                <th scope="row" className="px-3 py-2 text-left font-bold">
                  {row.label}
                </th>
                <td className="px-3 py-2 text-right font-mono text-xs text-muted-foreground">
                  {row.targetNow}
                </td>
                <td
                  className={cn(
                    'px-3 py-2 text-right font-mono text-xs',
                    row.willDelete > 0 ? 'font-bold text-destructive' : 'text-muted-foreground',
                  )}
                >
                  {row.willDelete > 0 ? `-${row.willDelete}` : '0'}
                </td>
                <td
                  className={cn(
                    'px-3 py-2 text-right font-mono text-xs',
                    row.willCopy > 0 ? 'font-bold text-success' : 'text-muted-foreground',
                  )}
                >
                  {row.willCopy > 0 ? `+${row.willCopy}` : '0'}
                </td>
              </tr>
            ))}
            <tr>
              <th scope="row" className="px-3 py-2 text-left font-medium">
                Server Info
              </th>
              <td className="max-w-[180px] truncate px-3 py-2 text-right text-xs text-muted-foreground" title={result.target.name}>
                {result.target.name}
              </td>
              <td className="px-3 py-2 text-right font-mono text-xs text-muted-foreground">
                —
              </td>
              <td className="px-3 py-2 text-right text-xs">
                {updateInfo ? (
                  <Badge variant="secondary">Overwrite name &amp; icon</Badge>
                ) : (
                  <span className="text-muted-foreground">Unchanged</span>
                )}
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <div className="grid gap-3 lg:grid-cols-2">
        <CountGroup
          title="Will be deleted on target"
          icon={Trash2Icon}
          counts={result.willDelete}
          tone="danger"
        />
        <CountGroup title="Will be cloned from source" icon={CopyIcon} counts={result.willClone} />
      </div>

      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <HashIcon aria-hidden="true" className="size-3.5" />
        Counts are server-side estimates; actual results depend on permissions and rate limits.
      </p>
    </div>
  )
}
