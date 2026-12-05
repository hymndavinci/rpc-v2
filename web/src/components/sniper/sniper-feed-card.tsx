import { useMemo, useState } from 'react'
import {
  CrosshairIcon,
  ExternalLinkIcon,
  LoaderCircleIcon,
  PaperclipIcon,
  SearchIcon,
  Trash2Icon,
} from 'lucide-react'

import type { SnipeEntry } from '@/api/sniper'
import { EmptyState } from '@/components/commands/list-states'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { StatusPill, type StatusTone } from '@/components/ui/status-badge'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { isSafeDiscordLink } from '@/lib/discord-links'
import { formatDateTime } from '@/lib/format'

type SnipeFilter = 'all' | 'delete' | 'edit' | 'ghost_ping'

interface SniperFeedCardProps {
  logs: SnipeEntry[]
  sniperEnabled: boolean
  clearingId: string | null
  busy: boolean
  onDeleteEntry: (id: string) => void
}

function isSafeHttpsUrl(raw: string | undefined): raw is string {
  if (!raw) return false
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'https:'
  } catch {
    return false
  }
}

function kindMeta(kind: SnipeEntry['kind']): { tone: StatusTone; label: string } {
  switch (kind) {
    case 'edit':
      return { tone: 'idle', label: 'Edited' }
    case 'ghost_ping':
      return { tone: 'info', label: 'Ghost Ping' }
    default:
      return { tone: 'dnd', label: 'Deleted' }
  }
}

function initials(name: string): string {
  return name.slice(0, 2).toUpperCase()
}

export function SniperFeedCard({
  logs,
  sniperEnabled,
  clearingId,
  busy,
  onDeleteEntry,
}: SniperFeedCardProps) {
  const [filter, setFilter] = useState<SnipeFilter>('all')
  const [search, setSearch] = useState('')

  const counts = useMemo(() => {
    let deletes = 0
    let edits = 0
    let ghostPings = 0
    for (const entry of logs) {
      if (entry.kind === 'delete') deletes += 1
      else if (entry.kind === 'edit') edits += 1
      else if (entry.kind === 'ghost_ping') ghostPings += 1
    }
    return { all: logs.length, delete: deletes, edit: edits, ghost_ping: ghostPings }
  }, [logs])

  const filteredLogs = useMemo(() => {
    const q = search.trim().toLowerCase()
    return logs.filter((entry) => {
      if (filter !== 'all' && entry.kind !== filter) return false
      if (q === '') return true
      const haystack = [
        entry.author,
        entry.channel,
        entry.guild,
        entry.content,
        entry.beforeContent ?? '',
        entry.afterContent ?? '',
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(q)
    })
  }, [logs, filter, search])

  return (
    <Card className="flex flex-col gap-0 overflow-hidden p-0">
      <CardHeader className="border-b border-separator px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <CardTitle as="h2">Captured events</CardTitle>
            <CardDescription>
              Live feed of deleted messages, edits, and ghost pings.
            </CardDescription>
          </div>
          <span className="font-mono text-xs tabular-nums text-muted-foreground">
            {filteredLogs.length} of {logs.length} shown
          </span>
        </div>
      </CardHeader>

      <CardContent className="space-y-3 p-4">
        <div className="flex flex-col gap-2.5 2xl:flex-row 2xl:items-center 2xl:justify-between">
          <Tabs
            className="min-w-0 max-w-full"
            value={filter}
            onValueChange={(next) => {
              if (
                next === 'all' ||
                next === 'delete' ||
                next === 'edit' ||
                next === 'ghost_ping'
              ) {
                setFilter(next)
              }
            }}
          >
            <TabsList className="w-full 2xl:w-auto">
              <TabsTrigger
                value="all"
                className="w-auto flex-auto shrink-0 gap-0.5 whitespace-nowrap px-2 text-xs sm:gap-1.5 sm:px-2.5"
              >
                <span>All</span>
                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                  {counts.all}
                </span>
              </TabsTrigger>
              <TabsTrigger
                value="delete"
                className="w-auto flex-auto shrink-0 gap-0.5 whitespace-nowrap px-2 text-xs sm:gap-1.5 sm:px-2.5"
              >
                <span>Deleted</span>
                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                  {counts.delete}
                </span>
              </TabsTrigger>
              <TabsTrigger
                value="edit"
                className="w-auto flex-auto shrink-0 gap-0.5 whitespace-nowrap px-2 text-xs sm:gap-1.5 sm:px-2.5"
              >
                <span>Edited</span>
                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                  {counts.edit}
                </span>
              </TabsTrigger>
              <TabsTrigger
                value="ghost_ping"
                className="w-auto flex-auto shrink-0 gap-0.5 whitespace-nowrap px-2 text-xs sm:gap-1.5 sm:px-2.5"
              >
                <span>Ghost Ping</span>
                <span className="font-mono text-xs tabular-nums text-muted-foreground">
                  {counts.ghost_ping}
                </span>
              </TabsTrigger>
            </TabsList>
          </Tabs>

          <div className="relative w-full 2xl:max-w-60 2xl:shrink-0">
            <SearchIcon
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search author, channel, content…"
              aria-label="Search snipe logs"
              className="pl-8 text-xs"
            />
          </div>
        </div>

        {logs.length === 0 ? (
          <EmptyState
            icon={CrosshairIcon}
            title={sniperEnabled ? 'No events captured yet' : 'Message Sniper is paused'}
            description={
              sniperEnabled
                ? 'Deleted messages, edits, and ghost pings will appear here in real time.'
                : 'Enable Message Sniper in the header to begin capturing events.'
            }
          />
        ) : filteredLogs.length === 0 ? (
          <div className="flex flex-col items-center gap-2 rounded-[3px] border border-dashed border-separator bg-secondary/40 py-8 text-center text-xs text-muted-foreground">
            <p>No captured events match your current filter.</p>
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => {
                setFilter('all')
                setSearch('')
              }}
            >
              Reset filters
            </Button>
          </div>
        ) : (
          <ul role="list" className="divide-y divide-separator rounded-[3px] border border-separator bg-background">
            {filteredLogs.map((entry) => {
              const meta = kindMeta(entry.kind)
              const safeJumpLink = isSafeDiscordLink(entry.link) ? entry.link : null
              const safeAttachments = entry.attachments.filter((att) =>
                isSafeHttpsUrl(att.url),
              )
              const isDeletingThis = clearingId === entry.id

              return (
                <li
                  key={entry.id}
                  className="space-y-2 px-3.5 py-3 transition-colors hover:bg-secondary/35"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <StatusPill tone={meta.tone} label={meta.label} />
                      <div className="flex min-w-0 items-center gap-1.5">
                        <Avatar size="sm" className="size-5 shrink-0 rounded-[3px] border border-border">
                          {entry.authorAvatar && (
                            <AvatarImage src={entry.authorAvatar} alt={entry.author} />
                          )}
                          <AvatarFallback className="rounded-[2px] bg-secondary font-mono text-xs font-semibold text-foreground">
                            {initials(entry.author)}
                          </AvatarFallback>
                        </Avatar>
                        <span
                          className="max-w-52 truncate text-xs font-semibold text-foreground"
                          title={entry.author}
                        >
                          {entry.author}
                        </span>
                      </div>
                      <span className="inline-flex max-w-full items-center gap-1 break-all rounded-[3px] border border-border bg-secondary px-1.5 py-0.5 font-mono text-xs text-foreground">
                        {entry.isDm ? 'DM' : `#${entry.channel}`}
                      </span>
                      {!entry.isDm && entry.guild && (
                        <span
                          className="max-w-48 truncate text-xs text-muted-foreground"
                          title={entry.guild}
                        >
                          {entry.guild}
                        </span>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <span className="font-mono text-xs tabular-nums text-muted-foreground">
                        {formatDateTime(entry.capturedAt)}
                      </span>
                      {safeJumpLink && (
                        <a
                          href={safeJumpLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={`Jump to message from ${entry.author} in Discord`}
                          title="Jump to message in Discord"
                          className="inline-flex size-7 items-center justify-center rounded-[3px] border border-transparent text-muted-foreground transition-colors hover:border-border hover:bg-card hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
                        >
                          <ExternalLinkIcon aria-hidden="true" className="size-3.5" />
                        </a>
                      )}
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-xs"
                        className="text-muted-foreground hover:text-destructive"
                        aria-label={`Remove captured message from ${entry.author}`}
                        disabled={busy}
                        onClick={() => onDeleteEntry(entry.id)}
                      >
                        {isDeletingThis ? (
                          <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
                        ) : (
                          <Trash2Icon aria-hidden="true" className="size-3.5" />
                        )}
                      </Button>
                    </div>
                  </div>

                  {entry.kind === 'edit' ? (
                    <div className="divide-y divide-separator rounded-[3px] border border-separator bg-secondary/35 text-xs">
                      <div className="flex items-start gap-2.5 px-2.5 py-2">
                        <span className="mt-0.5 inline-flex shrink-0 items-center rounded-[3px] border border-destructive/30 bg-card px-1.5 py-px font-mono text-xs font-semibold text-destructive">
                          Before
                        </span>
                        <p className="min-w-0 flex-1 whitespace-pre-wrap wrap-anywhere text-foreground">
                          {entry.beforeContent || (
                            <span className="italic text-muted-foreground">(empty)</span>
                          )}
                        </p>
                      </div>
                      <div className="flex items-start gap-2.5 px-2.5 py-2">
                        <span className="mt-0.5 inline-flex shrink-0 items-center rounded-[3px] border border-success/30 bg-card px-1.5 py-px font-mono text-xs font-semibold text-success">
                          After
                        </span>
                        <p className="min-w-0 flex-1 whitespace-pre-wrap wrap-anywhere text-foreground">
                          {entry.afterContent || (
                            <span className="italic text-muted-foreground">(empty)</span>
                          )}
                        </p>
                      </div>
                    </div>
                  ) : (
                    <p className="whitespace-pre-wrap wrap-anywhere text-sm text-foreground">
                      {entry.content !== '' ? (
                        entry.content
                      ) : (
                        <span className="text-xs italic text-muted-foreground">
                          (no text content)
                        </span>
                      )}
                    </p>
                  )}

                  {safeAttachments.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-0.5">
                      {safeAttachments.map((att, index) => (
                        <a
                          key={`${att.url}-${index}`}
                          href={att.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex max-w-60 items-center gap-1.5 rounded-[3px] border border-border bg-card px-2 py-1 font-mono text-xs text-foreground transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
                        >
                          <PaperclipIcon
                            aria-hidden="true"
                            className="size-3 shrink-0 text-muted-foreground"
                          />
                          <span className="truncate">{att.name}</span>
                        </a>
                      ))}
                    </div>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>
    </Card>
  )
}
