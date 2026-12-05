import { useMemo, useState } from 'react'
import { CoffeeIcon, ExternalLinkIcon, SearchIcon, TriangleAlertIcon } from 'lucide-react'

import type { AfkLog } from '@/api/afk'
import { ConfirmDeleteButton } from '@/components/commands/confirm-delete-button'
import { EmptyState, ErrorState, TableSkeleton } from '@/components/commands/list-states'
import { isSafeDiscordLink } from '@/lib/discord-links'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'

interface AfkLogsPanelProps {
  logs: AfkLog[]
  isLoading: boolean
  error?: unknown
  onRetry?: () => void
  pending: boolean
  onClearAll: () => void
  onRemove: (logId: string) => void
}

/** Recent mention logs with search filter plus per-item and bulk clearing (both confirmed). */
export function AfkLogsPanel({
  logs,
  isLoading,
  error,
  onRetry,
  pending,
  onClearAll,
  onRemove,
}: AfkLogsPanelProps) {
  const [search, setSearch] = useState('')

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (q === '') return logs
    return logs.filter((log) => {
      const haystack = `${log.user} ${log.content} ${log.guild} ${log.channel} ${log.time}`.toLowerCase()
      return haystack.includes(q)
    })
  }, [logs, search])

  return (
    <Card>
      <CardHeader>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <CardTitle>Recent mentions</CardTitle>
            <CardDescription>Who pinged you while AFK was enabled.</CardDescription>
          </div>
          <AlertDialog>
            <AlertDialogTrigger asChild>
              <Button variant="outline" size="sm" disabled={pending || logs.length === 0}>
                Clear all
              </Button>
            </AlertDialogTrigger>
            <AlertDialogContent size="sm">
              <AlertDialogHeader>
                <AlertDialogMedia>
                  <TriangleAlertIcon aria-hidden="true" />
                </AlertDialogMedia>
                <AlertDialogTitle>Clear all mention logs?</AlertDialogTitle>
                <AlertDialogDescription>
                  All {logs.length} log {logs.length === 1 ? 'entry' : 'entries'} will be deleted
                  permanently. This action cannot be undone.
                </AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction variant="destructive" onClick={onClearAll} disabled={pending}>
                  Clear all
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        {isLoading ? (
          <TableSkeleton rows={3} label="Loading mention logs" />
        ) : error ? (
          <ErrorState error={error} onRetry={onRetry} />
        ) : logs.length === 0 ? (
          <EmptyState
            icon={CoffeeIcon}
            title="No mentions yet"
            description="Mentions recorded while you are away will appear here."
          />
        ) : (
          <>
            <div className="relative">
              <SearchIcon
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Filter by user, message, server or channel…"
                aria-label="Filter mention logs"
                className="pl-8 text-sm"
              />
            </div>

            {filteredLogs.length === 0 ? (
              <div className="flex flex-col items-center gap-2 rounded-[3px] border border-dashed border-separator bg-secondary/40 py-6 text-center text-xs text-muted-foreground">
                <p>No mentions match &ldquo;{search.trim()}&rdquo;.</p>
                <Button type="button" variant="outline" size="xs" onClick={() => setSearch('')}>
                  Clear search
                </Button>
              </div>
            ) : (
              <ul role="list" className="space-y-2">
                {filteredLogs.map((log) => (
                  <li
                    key={log.id}
                    className="flex items-start justify-between gap-3 rounded-[3px] border border-separator bg-secondary/40 px-3 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">{log.user}</p>
                      {log.content !== '' && (
                        <p className="mt-0.5 line-clamp-2 wrap-anywhere text-sm text-muted-foreground">
                          “{log.content}”
                        </p>
                      )}
                      <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                        <span>{log.time}</span>
                        <span aria-hidden="true">·</span>
                        <span className="min-w-0 max-w-full truncate">
                          {log.guild}
                          {log.channel !== '' ? ` #${log.channel}` : ''}
                        </span>
                        {isSafeDiscordLink(log.link) && (
                          <a
                            href={log.link}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 underline-offset-2 hover:underline"
                          >
                            <ExternalLinkIcon aria-hidden="true" className="size-3" />
                            Open
                          </a>
                        )}
                      </p>
                    </div>
                    <ConfirmDeleteButton
                      itemLabel={`mention from ${log.user}`}
                      description="This log entry will be removed permanently."
                      pending={pending}
                      onConfirm={() => onRemove(log.id)}
                    />
                  </li>
                ))}
              </ul>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
