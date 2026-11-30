import { useMemo } from 'react'
import { Link } from 'react-router-dom'
import { ExternalLinkIcon, InboxIcon, RefreshCwIcon, TriangleAlertIcon } from 'lucide-react'

import { useLogs } from '@/api/home'
import type { LogEntry } from '@/api/home'
import { friendlyErrorMessage } from '@/lib/errors'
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
import { cn } from '@/lib/utils'

const MAX_LOGS = 50

const DISCORD_HOSTS = new Set([
  'discord.com',
  'ptb.discord.com',
  'canary.discord.com',
  'discordapp.com',
])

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

export function isSafeDiscordLink(link: string | undefined): link is string {
  if (!link) return false
  try {
    const parsed = new URL(link)
    return parsed.protocol === 'https:' && DISCORD_HOSTS.has(parsed.hostname)
  } catch {
    return false
  }
}

function LogsSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading activity logs" className="space-y-3">
      {Array.from({ length: 6 }).map((_, index) => (
        <div key={index} className="space-y-1">
          <Skeleton className="h-3 w-44" />
          <Skeleton className="h-3 w-full max-w-72" />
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
    <li className="px-2 py-2 transition-colors hover:bg-default/40">
      <div className="flex items-center justify-between gap-2">
        <span className="truncate font-medium text-foreground">{entry.user}</span>
        <div className="flex shrink-0 items-center gap-1.5">
          <span className="tabular-nums text-muted-foreground">
            {formatLogTime(entry.time)}
          </span>
          {safeLink && (
            <a
              href={safeLink}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Open message from ${entry.user} in Discord`}
              title="Jump to message in Discord"
              className="inline-flex items-center rounded p-0.5 text-muted-foreground transition-colors hover:bg-default hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <ExternalLinkIcon aria-hidden="true" className="size-3" />
            </a>
          )}
        </div>
      </div>
      <p className="mt-1 line-clamp-2 break-words text-muted-foreground">
        <span className="rounded bg-default px-1 py-px font-medium text-foreground/80">
          {source}
        </span>{' '}
        <span>{entry.content}</span>
      </p>
    </li>
  )
}

export function LiveLogsPanel() {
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
    <Card className="flex h-full flex-col gap-2 p-3">
      <CardHeader>
        <CardTitle>
          <h2>Live logs</h2>
        </CardTitle>
        <CardDescription>Newest mentions and DMs captured while AFK.</CardDescription>
        <CardAction className="flex items-center gap-1.5">
          <Button asChild variant="ghost" size="xs">
            <Link to="/afk">Manage AFK</Link>
          </Button>
          <Button
            variant="outline"
            size="icon-sm"
            aria-label="Refresh logs"
            onClick={() => void refetch()}
            disabled={isFetching}
          >
            <RefreshCwIcon
              aria-hidden="true"
              className={cn(isFetching && 'animate-spin')}
            />
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="flex flex-1 flex-col overflow-hidden">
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
              <Button variant="outline" size="xs" onClick={() => void refetch()}>
                Retry
              </Button>
            </AlertAction>
          </Alert>
        ) : logs.length === 0 ? (
          <div
            role="status"
            className="flex min-h-80 flex-1 flex-col items-center justify-center gap-2 rounded-md border border-dashed p-4 text-center"
          >
            <InboxIcon aria-hidden="true" className="size-6 text-muted-foreground" />
            <p className="text-sm font-medium">No activity logged yet</p>
            <p className="max-w-64 text-xs text-muted-foreground">
              Mentions and direct messages will appear here once they arrive.
            </p>
          </div>
        ) : (
          <ScrollArea className="h-80 shrink-0 rounded-md border">
            <ul role="list" className="divide-y font-mono text-xs">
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
