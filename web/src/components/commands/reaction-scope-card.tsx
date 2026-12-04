import { useMemo, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { GlobeIcon, HashIcon, PlusIcon, SearchIcon } from 'lucide-react'

import type { EntityMatch, ReactionConfig } from '@/api/commands'
import { useSession } from '@/api/session'
import { fetchGuilds, welcomerGuildsQueryKey, type GuildOption } from '@/api/welcomer'
import { EntityField } from '@/components/commands/entity-validator'
import { ConfirmDeleteButton } from '@/components/commands/confirm-delete-button'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'

interface ReactionScopeCardProps {
  config: ReactionConfig
  saving: boolean
  onChange: (next: ReactionConfig) => void
}

function guildName(config: ReactionConfig, id: string): string {
  return config.enrichedServers.find((guild) => guild.id === id)?.name ?? 'Unknown Server'
}

function channelInfo(config: ReactionConfig, id: string): { name: string; guildName: string } {
  const match = config.enrichedChannels.find((channel) => channel.id === id)
  return { name: match?.name ?? 'Unknown Channel', guildName: match?.guildName ?? 'Unknown Server' }
}

/** Global switch plus the server/channel scoping lists for autoreactions. */
export function ReactionScopeCard({ config, saving, onChange }: ReactionScopeCardProps) {
  const { data: session } = useSession()
  const activeAccount = session?.status === 'authenticated' ? session.data.activeAccount : null
  const guildsQuery = useQuery({
    queryKey: welcomerGuildsQueryKey(activeAccount),
    queryFn: fetchGuilds,
    staleTime: 60_000,
  })

  const [guildMatch, setGuildMatch] = useState<EntityMatch | null>(null)
  const [channelMatch, setChannelMatch] = useState<EntityMatch | null>(null)
  const [serverReset, setServerReset] = useState(0)
  const [channelReset, setChannelReset] = useState(0)
  const [guildSearch, setGuildSearch] = useState('')

  const availableGuilds = useMemo(() => {
    const enabledSet = new Set(config.enabledServers)
    const query = guildSearch.trim().toLowerCase()
    return (guildsQuery.data ?? [])
      .filter((guild) => !enabledSet.has(guild.id))
      .filter(
        (guild) =>
          query === '' ||
          guild.name.toLowerCase().includes(query) ||
          guild.id.includes(query),
      )
  }, [guildsQuery.data, config.enabledServers, guildSearch])

  const addGuildOption = (guild: GuildOption) => {
    if (config.enabledServers.includes(guild.id)) return
    onChange({
      ...config,
      enabledServers: [...config.enabledServers, guild.id],
      enrichedServers: [
        ...config.enrichedServers.filter((item) => item.id !== guild.id),
        { id: guild.id, name: guild.name, icon: guild.icon },
      ],
    })
  }

  const addServer = () => {
    if (!guildMatch || config.enabledServers.includes(guildMatch.id)) return
    onChange({
      ...config,
      enabledServers: [...config.enabledServers, guildMatch.id],
      enrichedServers: [
        ...config.enrichedServers.filter((guild) => guild.id !== guildMatch.id),
        { id: guildMatch.id, name: guildMatch.label, icon: guildMatch.iconUrl },
      ],
    })
    setGuildMatch(null)
    setServerReset((current) => current + 1)
  }

  const addChannel = () => {
    if (!channelMatch || config.enabledChannels.includes(channelMatch.id)) return
    onChange({
      ...config,
      enabledChannels: [...config.enabledChannels, channelMatch.id],
      enrichedChannels: [
        ...config.enrichedChannels.filter((channel) => channel.id !== channelMatch.id),
        {
          id: channelMatch.id,
          name: channelMatch.label,
          guildName: channelMatch.detail ?? 'Unknown Server',
          guildIcon: channelMatch.iconUrl,
        },
      ],
    })
    setChannelMatch(null)
    setChannelReset((current) => current + 1)
  }

  const cachedGuildCount = guildsQuery.data?.length ?? 0

  return (
    <Card>
      <CardHeader>
        <CardTitle>Scope</CardTitle>
        <CardDescription>
          Reactions fire everywhere when global is on, or only in the servers and
          channels listed below.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <section aria-labelledby="reaction-servers-heading" className="space-y-3">
          <h2 id="reaction-servers-heading" className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <GlobeIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />
            Servers ({config.enabledServers.length})
          </h2>
          {config.enabledServers.length > 0 ? (
            <ul className="divide-y divide-separator rounded-[3px] border border-separator bg-card">
              {config.enabledServers.map((id) => (
                <li key={id} className="flex items-center gap-2.5 px-3 py-2">
                  <Avatar className="size-6">
                    <AvatarImage src={config.enrichedServers.find((g) => g.id === id)?.icon} alt="" />
                    <AvatarFallback className="text-xs">{guildName(config, id).charAt(0)}</AvatarFallback>
                  </Avatar>
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{guildName(config, id)}</span>
                  <span className="hidden font-mono text-xs text-muted-foreground sm:inline">{id}</span>
                  <ConfirmDeleteButton
                    itemLabel={guildName(config, id)}
                    description="Reactions will no longer run in this server."
                    pending={saving}
                    onConfirm={() =>
                      onChange({ ...config, enabledServers: config.enabledServers.filter((s) => s !== id) })
                    }
                  />
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">
              No servers added — reactions only run where global is enabled or a channel is listed.
            </p>
          )}

          {cachedGuildCount > 0 && (
            <div className="space-y-2 rounded-[3px] border border-separator bg-secondary/40 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-muted-foreground">
                  Quick pick from cached servers
                </span>
                <div className="relative w-full sm:w-56">
                  <SearchIcon
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    value={guildSearch}
                    onChange={(event) => setGuildSearch(event.target.value)}
                    placeholder="Search servers…"
                    aria-label="Search cached servers"
                    className="h-8 pl-8 text-xs"
                    disabled={saving}
                  />
                </div>
              </div>

              {availableGuilds.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  {guildSearch.trim() !== ''
                    ? 'No matching servers available to add.'
                    : 'All cached servers are already added.'}
                </p>
              ) : (
                <ul
                  role="list"
                  aria-label="Available cached servers"
                  className="grid max-h-40 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-2"
                >
                  {availableGuilds.slice(0, 30).map((guild) => (
                    <li key={guild.id}>
                      <button
                        type="button"
                        disabled={saving}
                        onClick={() => addGuildOption(guild)}
                        className="flex w-full items-center gap-2 rounded-[3px] border border-separator bg-card px-2.5 py-1.5 text-left text-xs transition-colors hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:opacity-50"
                      >
                        <Avatar className="size-5 shrink-0">
                          {guild.icon && <AvatarImage src={guild.icon} alt="" />}
                          <AvatarFallback className="text-xs">
                            {guild.name.charAt(0).toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        <span className="min-w-0 flex-1 truncate font-medium">{guild.name}</span>
                        <PlusIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          <div className="flex items-start gap-2">
            <EntityField
              kind="guild"
              label="Add by server ID"
              placeholder="Server ID"
              hint="Validated against the bot's server cache."
              disabled={saving}
              clearSignal={serverReset}
              onResolved={setGuildMatch}
            />
            <Button type="button" size="sm" className="mt-7 shrink-0" disabled={saving || !guildMatch} onClick={addServer}>
              <PlusIcon aria-hidden="true" />
              Add
            </Button>
          </div>
        </section>

        <Separator />

        <section aria-labelledby="reaction-channels-heading" className="space-y-2">
          <h2 id="reaction-channels-heading" className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
            <HashIcon aria-hidden="true" className="size-3.5 text-muted-foreground" />
            Channels ({config.enabledChannels.length})
          </h2>
          {config.enabledChannels.length > 0 ? (
            <ul className="divide-y divide-separator rounded-[3px] border border-separator bg-card">
              {config.enabledChannels.map((id) => {
                const info = channelInfo(config, id)
                return (
                  <li key={id} className="flex items-center gap-2.5 px-3 py-2">
                    <HashIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                    <span className="min-w-0 flex-1 truncate text-sm">
                      #{info.name}
                      <span className="ml-1.5 text-xs text-muted-foreground">{info.guildName}</span>
                    </span>
                    <span className="hidden font-mono text-xs text-muted-foreground lg:inline">{id}</span>
                    <ConfirmDeleteButton
                      itemLabel={`#${info.name}`}
                      description="Reactions will no longer run in this channel."
                      pending={saving}
                      onConfirm={() =>
                        onChange({ ...config, enabledChannels: config.enabledChannels.filter((c) => c !== id) })
                      }
                    />
                  </li>
                )
              })}
            </ul>
          ) : (
            <p className="text-xs text-muted-foreground">
              No channels added — add one to scope reactions to a specific channel.
            </p>
          )}
          <div className="flex items-start gap-2">
            <EntityField
              kind="channel"
              label="Add a channel"
              placeholder="Channel ID"
              disabled={saving}
              clearSignal={channelReset}
              onResolved={setChannelMatch}
            />
            <Button type="button" size="sm" className="mt-7 shrink-0" disabled={saving || !channelMatch} onClick={addChannel}>
              <PlusIcon aria-hidden="true" />
              Add
            </Button>
          </div>
        </section>
      </CardContent>
    </Card>
  )
}
