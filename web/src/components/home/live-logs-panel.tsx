import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { ExternalLinkIcon, InboxIcon, RefreshCwIcon, TriangleAlertIcon } from 'lucide-react'

import { useLogs } from '@/api/home'
import type { LogEntry } from '@/api/home'
import { useLiveStreamState } from '@/hooks/use-live-events'
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Skeleton } from '@/components/ui/skeleton'
import { isSafeDiscordLink } from '@/lib/discord-links'
import { friendlyErrorMessage } from '@/lib/errors'
import { cn } from '@/lib/utils'

const MAX_LOGS = 50

const logTimeFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

function formatLogTime(raw: string): string {
  const parsed = new Date(raw)
  return Number.isNaN(parsed.getTime()) ? raw : logTimeFormat.format(parsed)
}

function LogsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading activity logs" className="space-y-3">
      {Array.from({ length: 6 }).map((_, index) => (
        <div key={index} className="space-y-1.5">
          <Skeleton className="h-3.5 w-44 rounded-[3px]" />
          <Skeleton className="h-3.5 w-full max-w-72 rounded-[3px]" />
        </div>
      ))}
    </div>
  )
}

function LogItem({ entry }: { entry: LogEntry }) {
  const source =
    entry.guild === 'Direct Message' ? 'DM' : entry.channel ? `#${entry.channel}` : entry.guild
  const safeLink = isSafeDiscordLink(entry.link) ? entry.link : null

  return (
    <li className="px-3 py-2.5 transition-colors hover:bg-secondary/50">
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span
            className="size-1.5 shrink-0 rounded-[1px] bg-muted-foreground/60"
            aria-hidden="true"
          />
          <span className="truncate font-sans text-xs font-semibold text-foreground">
            {entry.user}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <span className="font-mono text-xs tabular-nums text-muted-foreground">
            {formatLogTime(entry.time)}
          </span>
          {safeLink && (
            <a
              href={safeLink}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Open message from ${entry.user} in Discord`}
              title="Jump to message in Discord"
              className="inline-flex size-7 items-center justify-center rounded-[3px] border border-transparent text-muted-foreground transition-colors hover:border-border hover:bg-card hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
            >
              <ExternalLinkIcon aria-hidden="true" className="size-3.5" />
            </a>
          )}
        </div>
      </div>
      <p className="mt-1.5 line-clamp-2 wrap-anywhere text-xs text-muted-foreground">
        <span className="mr-1.5 inline-block rounded-[3px] border border-border bg-secondary px-1.5 py-px font-mono text-xs font-medium text-foreground">
          {source}
        </span>
        <span className="font-sans text-foreground/90">{entry.content}</span>
      </p>
    </li>
  )
}

export function LiveLogsPanel() {
  const streamState = useLiveStreamState()
  const isSseLive = streamState === 'live'
  const { data, isPending, isError, error, refetch, isFetching } = useLogs()
  // afklog.json is served verbatim; drop malformed entries instead of crashing on them.
  const logs = useMemo(
    () =>
      Array.isArray(data)
        ? data
            .filter((entry): entry is LogEntry => entry !== null && typeof entry === 'object')
            .slice(0, MAX_LOGS)
        : [],
    [data],
  )

  return (
    <Card className="flex flex-col gap-0 overflow-hidden p-0">
      <CardHeader className="border-b border-separator px-4 py-3">
        <CardTitle as="h2">AFK mentions &amp; DMs</CardTitle>
        <CardDescription>
          {isSseLive
            ? 'Live stream via SSE.'
            : 'Newest mentions and DMs sampled every 5 seconds.'}
        </CardDescription>
        <CardAction className="flex flex-wrap items-center justify-start gap-1.5 sm:justify-end">
          {isSseLive && (
            <span
              title="Connected to real-time SSE log stream"
              className="inline-flex items-center gap-1.5 rounded-[3px] border border-border bg-secondary px-2 py-0.5 font-mono text-xs font-medium text-foreground select-none"
            >
              <span aria-hidden="true" className="size-1.5 rounded-[1px] bg-status-online" />
              SSE
            </span>
          )}
          <Button asChild variant="outline" size="sm">
            <Link to="/afk">Manage AFK</Link>
          </Button>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Refresh logs"
            onClick={() => void refetch()}
            disabled={isFetching}
          >
            <RefreshCwIcon aria-hidden="true" className={cn(isFetching && 'animate-spin')} />
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-col overflow-hidden p-4">
        {isPending ? (
          <LogsSkeleton />
        ) : isError ? (
          <Alert variant="destructive">
            <TriangleAlertIcon aria-hidden="true" />
            <AlertTitle>Logs unavailable</AlertTitle>
            <AlertDescription>
              {friendlyErrorMessage(error, 'Could not load the activity log.')}
            </AlertDescription>
            <AlertAction>
              <Button variant="outline" size="sm" onClick={() => void refetch()}>
                Retry
              </Button>
            </AlertAction>
          </Alert>
        ) : logs.length === 0 ? (
          <div
            role="status"
            className="flex h-56 flex-col items-center justify-center gap-2 rounded-[3px] border border-dashed border-border bg-secondary/30 p-4 text-center"
          >
            <InboxIcon aria-hidden="true" className="size-6 text-muted-foreground" />
            <p className="text-sm font-semibold text-foreground">No activity logged yet</p>
            <p className="max-w-64 text-xs text-muted-foreground">
              Mentions and direct messages will appear here once they arrive.
            </p>
          </div>
        ) : (
          <ScrollArea className="h-80 max-h-80 rounded-[3px] border border-separator bg-background">
            <ul role="list" className="divide-y divide-separator font-mono text-xs">
              {logs.map((entry, index) => (
                <LogItem key={`${entry.id}-${index}`} entry={entry} />
              ))}
            </ul>
          </ScrollArea>
        )}
      </CardContent>
    </Card>
  )
}
