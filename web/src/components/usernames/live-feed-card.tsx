import { ActivityIcon, DownloadIcon } from 'lucide-react'

import type { CheckOutcome, RecentUsernameCheck } from '@/api/username-watch'
import { EmptyState } from '@/components/commands/list-states'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { ScrollArea } from '@/components/ui/scroll-area'
import { StatusPill } from '@/components/ui/status-badge'
import { formatNumber } from '@/lib/format'
import { formatCheckTime, outcomeMeta } from './watch-helpers'

interface LiveFeedCardProps {
  running: boolean
  lastCheckedName: string
  lastCheckedResult: CheckOutcome
  remaining: number
  queuePreview: string[]
  recentChecks: RecentUsernameCheck[]
}

export function LiveFeedCard({
  running,
  lastCheckedName,
  lastCheckedResult,
  remaining,
  queuePreview,
  recentChecks,
}: LiveFeedCardProps) {
  const visibleChecks = recentChecks.slice(0, 40)
  const previewSlice = queuePreview.slice(0, 8)
  const overflowCount = Math.max(0, remaining - previewSlice.length)
  const lastOutcome = lastCheckedResult ? outcomeMeta(lastCheckedResult) : null

  return (
    <Card className="flex flex-col gap-0 overflow-hidden p-0">
      <CardHeader className="border-b border-separator px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <CardTitle as="h2">Live Check Feed</CardTitle>
            <CardDescription className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span>
                Last checked:{' '}
                <span className="font-mono font-medium text-foreground">
                  {lastCheckedName || '—'}
                </span>
              </span>
              {lastOutcome && (
                <span className="font-mono text-xs text-muted-foreground">
                  ({lastOutcome.label})
                </span>
              )}
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">
                {formatNumber(remaining)} upcoming
              </span>
            </CardDescription>
          </div>

          <div className="flex items-center gap-2">
            {remaining > 0 && (
              <Button asChild variant="outline" size="xs">
                <a
                  href="/api/username-watch/export?type=queue"
                  download="username-queue.txt"
                >
                  <DownloadIcon aria-hidden="true" className="size-3.5" />
                  Export Queue
                </a>
              </Button>
            )}
            <span className="font-mono text-xs tabular-nums text-muted-foreground">
              {visibleChecks.length} recent
            </span>
          </div>
        </div>
      </CardHeader>

      <CardContent className="space-y-3 p-4">
        {previewSlice.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 rounded-[3px] border border-separator bg-secondary/40 px-2.5 py-2">
            <span className="text-xs font-medium text-muted-foreground">Up next:</span>
            {previewSlice.map((name, index) => (
              <span
                key={`${name}-${index}`}
                className="rounded-[3px] border border-border bg-card px-1.5 py-0.5 font-mono text-xs text-foreground"
              >
                {name}
              </span>
            ))}
            {overflowCount > 0 && (
              <span className="font-mono text-xs tabular-nums text-muted-foreground">
                +{formatNumber(overflowCount)} more
              </span>
            )}
          </div>
        )}

        {visibleChecks.length === 0 ? (
          <EmptyState
            icon={ActivityIcon}
            title={running ? 'Waiting for first check…' : 'No checks recorded yet'}
            description={
              running
                ? 'Live availability checks will stream here automatically.'
                : 'Start the watcher or test a single username to populate the live feed.'
            }
          />
        ) : (
          <ScrollArea className="max-h-96 rounded-[3px] border border-separator bg-background">
            <ul role="list" className="divide-y divide-separator">
              {visibleChecks.map((entry, index) => {
                const meta = outcomeMeta(entry.result)
                return (
                  <li
                    key={`${entry.username}-${entry.at}-${index}`}
                    className="flex items-center justify-between gap-3 px-3 py-2 transition-colors hover:bg-secondary/35"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <StatusPill tone={meta.tone} label={meta.label} />
                      <span className="truncate font-mono text-xs font-semibold text-foreground">
                        {entry.username}
                      </span>
                    </div>
                    <span className="shrink-0 font-mono text-xs tabular-nums text-muted-foreground">
                      {formatCheckTime(entry.at)}
                    </span>
                  </li>
                )
              })}
            </ul>
          </ScrollArea>
        )}
      </CardContent>
    </Card>
  )
}
