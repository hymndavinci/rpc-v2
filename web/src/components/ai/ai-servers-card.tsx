import { useMemo, useState } from 'react'
import { BotIcon, SearchIcon } from 'lucide-react'

import type { EnrichedServer } from '@/api/ai'
import { EmptyState, ErrorState } from '@/components/commands/list-states'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'

interface AiServersCardProps {
  servers: EnrichedServer[]
  enabledIds: string[]
  saving: boolean
  onToggle: (id: string, enabled: boolean) => void
  /** Guild-list failure from the parent query, if any. */
  guildsError?: unknown
  onRetryGuilds?: () => void
}

/** Multi-select of servers the assistant may reply in. */
export function AiServersCard({
  servers,
  enabledIds,
  saving,
  onToggle,
  guildsError,
  onRetryGuilds,
}: AiServersCardProps) {
  const [search, setSearch] = useState('')
  const [enabledOnly, setEnabledOnly] = useState(false)

  const enabledCount = servers.filter((server) => enabledIds.includes(server.id)).length

  const filteredServers = useMemo(() => {
    const q = search.trim().toLowerCase()
    return servers.filter((server) => {
      if (enabledOnly && !enabledIds.includes(server.id)) return false
      if (q === '') return true
      return server.name.toLowerCase().includes(q) || server.id.includes(q)
    })
  }, [servers, enabledIds, enabledOnly, search])

  return (
    <Card>
      <CardHeader>
        <CardTitle>Enabled servers</CardTitle>
        <CardDescription>The assistant replies in these servers without a ping.</CardDescription>
        {servers.length > 0 && (
          <CardAction>
            <Badge variant="secondary" className="tabular-nums">
              {enabledCount} of {servers.length} enabled
            </Badge>
          </CardAction>
        )}
      </CardHeader>
      <CardContent>
        {guildsError !== undefined && servers.length === 0 ? (
          <ErrorState error={guildsError} onRetry={onRetryGuilds} />
        ) : servers.length === 0 ? (
          <EmptyState
            icon={BotIcon}
            title="No servers found"
            description="Your account's servers will be listed here once they load."
          />
        ) : (
          <>
            {guildsError !== undefined && (
              <p role="alert" className="mb-3 flex flex-wrap items-center gap-x-2 text-xs text-destructive">
                <span>Could not refresh the server list — showing servers from the saved config.</span>
                {onRetryGuilds && (
                  <button
                    type="button"
                    className="font-medium underline underline-offset-2"
                    onClick={onRetryGuilds}
                  >
                    Retry
                  </button>
                )}
              </p>
            )}

            <div className="mb-3 flex flex-wrap items-center gap-2">
              <div className="relative min-w-44 flex-1">
                <SearchIcon
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search servers…"
                  aria-label="Search AI servers"
                  className="pl-8 text-sm"
                />
              </div>
              <Button
                type="button"
                size="sm"
                variant={enabledOnly ? 'default' : 'outline'}
                aria-pressed={enabledOnly}
                onClick={() => setEnabledOnly((current) => !current)}
                className="shrink-0"
              >
                Enabled only
              </Button>
            </div>

            {filteredServers.length === 0 ? (
              <div className="flex flex-col items-center gap-2 rounded-[3px] border border-dashed border-separator bg-secondary/40 py-6 text-center text-xs text-muted-foreground">
                <p>No servers match the current filter.</p>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => {
                    setSearch('')
                    setEnabledOnly(false)
                  }}
                >
                  Reset filters
                </Button>
              </div>
            ) : (
              <ul role="list" className="grid max-h-80 gap-2 overflow-y-auto pr-1 pb-1 sm:grid-cols-2 xl:grid-cols-1">
                {filteredServers.map((server) => {
                  const enabled = enabledIds.includes(server.id)
                  return (
                    <li
                      key={server.id}
                      className={
                        enabled
                          ? 'flex items-center justify-between gap-3 rounded-[3px] border border-border bg-secondary px-3 py-2'
                          : 'flex items-center justify-between gap-3 rounded-[3px] border border-separator bg-secondary/40 px-3 py-2'
                      }
                    >
                      <Label htmlFor={`ai-server-${server.id}`} className="min-w-0">
                        <span className="flex min-w-0 items-center gap-2">
                          <Avatar className="size-7">
                            {server.icon !== '' && <AvatarImage src={server.icon} alt="" />}
                            <AvatarFallback className="text-xs">
                              {server.name.charAt(0).toUpperCase()}
                            </AvatarFallback>
                          </Avatar>
                          <span className="truncate text-sm font-medium">{server.name}</span>
                        </span>
                      </Label>
                      <Switch
                        id={`ai-server-${server.id}`}
                        checked={enabled}
                        disabled={saving}
                        onCheckedChange={(checked) => onToggle(server.id, checked)}
                        aria-label={`${enabled ? 'Disable' : 'Enable'} AI in ${server.name}`}
                      />
                    </li>
                  )
                })}
              </ul>
            )}
          </>
        )}
        <p className="mt-3 text-xs text-muted-foreground">
          Changes apply immediately after saving.
        </p>
      </CardContent>
    </Card>
  )
}
