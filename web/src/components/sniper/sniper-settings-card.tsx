import { useId, useMemo, useState, type FormEvent } from 'react'
import { LoaderCircleIcon, RotateCcwIcon, SearchIcon, SendIcon } from 'lucide-react'

import type { SniperConfig, SniperConfigPatch, SniperGuildOption } from '@/api/sniper'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'
import { UnsavedChangesDialog } from '@/components/ui/unsaved-changes-dialog'
import { useUnsavedChanges } from '@/hooks/use-unsaved-changes'
import { cn } from '@/lib/utils'

const MIN_MAX_LOGS = 20
const MAX_MAX_LOGS = 250

const DISCORD_WEBHOOK_HOSTS = new Set([
  'discord.com',
  'canary.discord.com',
  'ptb.discord.com',
  'discordapp.com',
])

function isValidDiscordWebhookUrl(raw: string): boolean {
  try {
    const parsed = new URL(raw)
    if (parsed.protocol !== 'https:') return false
    if (!DISCORD_WEBHOOK_HOSTS.has(parsed.hostname)) return false
    return /^\/api\/(v\d+\/)?webhooks\/\d+\/[^/]+/.test(parsed.pathname)
  } catch {
    return false
  }
}

interface SniperSettingsCardProps {
  config: SniperConfig
  guilds: SniperGuildOption[]
  saving: boolean
  testingWebhook: boolean
  onSave: (patch: SniperConfigPatch) => void
  onTestWebhook: () => void
}

function parseChannelIds(raw: string): string[] {
  const seen = new Set<string>()
  const result: string[] = []
  for (const part of raw.split(/[\s,]+/)) {
    const trimmed = part.trim()
    if (trimmed !== '' && !seen.has(trimmed)) {
      seen.add(trimmed)
      result.push(trimmed)
    }
  }
  return result
}

function sameStringList(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false
  const sortedA = [...a].sort()
  const sortedB = [...b].sort()
  return sortedA.every((item, index) => item === sortedB[index])
}

export function SniperSettingsCard({
  config,
  guilds,
  saving,
  testingWebhook,
  onSave,
  onTestWebhook,
}: SniperSettingsCardProps) {
  const idPrefix = useId()

  const [trackDeletes, setTrackDeletes] = useState(config.trackDeletes)
  const [trackEdits, setTrackEdits] = useState(config.trackEdits)
  const [trackGhostPings, setTrackGhostPings] = useState(config.trackGhostPings)
  const [trackDms, setTrackDms] = useState(config.trackDms)
  const [trackGuilds, setTrackGuilds] = useState(config.trackGuilds)
  const [ignoreBots, setIgnoreBots] = useState(config.ignoreBots)
  const [ignoreSelf, setIgnoreSelf] = useState(config.ignoreSelf)
  const [maxLogsText, setMaxLogsText] = useState(String(config.maxLogs))
  const [guildIds, setGuildIds] = useState<string[]>(config.guildIds)
  const [channelIdsText, setChannelIdsText] = useState(config.channelIds.join(', '))
  const [guildSearch, setGuildSearch] = useState('')
  const [maxLogsError, setMaxLogsError] = useState<string | null>(null)
  const [webhookEnabled, setWebhookEnabled] = useState(config.webhookEnabled)
  const [useDefaultWebhook, setUseDefaultWebhook] = useState(config.useDefaultWebhook)
  const [webhookUrlText, setWebhookUrlText] = useState('')
  const [clearSavedWebhook, setClearSavedWebhook] = useState(false)
  const [webhookError, setWebhookError] = useState<string | null>(null)

  const parsedChannelIds = useMemo(() => parseChannelIds(channelIdsText), [channelIdsText])
  const parsedMaxLogs = /^\d+$/.test(maxLogsText.trim())
    ? Number.parseInt(maxLogsText.trim(), 10)
    : Number.NaN

  const isDirty =
    trackDeletes !== config.trackDeletes ||
    trackEdits !== config.trackEdits ||
    trackGhostPings !== config.trackGhostPings ||
    trackDms !== config.trackDms ||
    trackGuilds !== config.trackGuilds ||
    ignoreBots !== config.ignoreBots ||
    ignoreSelf !== config.ignoreSelf ||
    parsedMaxLogs !== config.maxLogs ||
    !sameStringList(guildIds, config.guildIds) ||
    !sameStringList(parsedChannelIds, config.channelIds) ||
    webhookEnabled !== config.webhookEnabled ||
    useDefaultWebhook !== config.useDefaultWebhook ||
    webhookUrlText.trim() !== '' ||
    clearSavedWebhook

  const unsavedPrompt = useUnsavedChanges(isDirty)

  const filteredGuilds = useMemo(() => {
    const q = guildSearch.trim().toLowerCase()
    if (q === '') return guilds
    return guilds.filter(
      (guild) => guild.name.toLowerCase().includes(q) || guild.id.includes(q),
    )
  }, [guilds, guildSearch])

  const resetForm = () => {
    setTrackDeletes(config.trackDeletes)
    setTrackEdits(config.trackEdits)
    setTrackGhostPings(config.trackGhostPings)
    setTrackDms(config.trackDms)
    setTrackGuilds(config.trackGuilds)
    setIgnoreBots(config.ignoreBots)
    setIgnoreSelf(config.ignoreSelf)
    setMaxLogsText(String(config.maxLogs))
    setGuildIds(config.guildIds)
    setChannelIdsText(config.channelIds.join(', '))
    setMaxLogsError(null)
    setWebhookEnabled(config.webhookEnabled)
    setUseDefaultWebhook(config.useDefaultWebhook)
    setWebhookUrlText('')
    setClearSavedWebhook(false)
    setWebhookError(null)
  }

  const toggleGuild = (guildId: string) => {
    setGuildIds((prev) =>
      prev.includes(guildId) ? prev.filter((id) => id !== guildId) : [...prev, guildId],
    )
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (saving) return

    if (
      !Number.isFinite(parsedMaxLogs) ||
      parsedMaxLogs < MIN_MAX_LOGS ||
      parsedMaxLogs > MAX_MAX_LOGS
    ) {
      setMaxLogsError(`Enter a value between ${MIN_MAX_LOGS} and ${MAX_MAX_LOGS}.`)
      return
    }

    setMaxLogsError(null)

    const trimmedWebhook = webhookUrlText.trim()
    if (trimmedWebhook !== '' && !isValidDiscordWebhookUrl(trimmedWebhook)) {
      setWebhookError('Enter a valid Discord webhook URL (https://discord.com/api/webhooks/...).')
      return
    }
    setWebhookError(null)

    onSave({
      trackDeletes,
      trackEdits,
      trackGhostPings,
      trackDms,
      trackGuilds,
      ignoreBots,
      ignoreSelf,
      maxLogs: parsedMaxLogs,
      guildIds,
      channelIds: parsedChannelIds,
      webhookEnabled,
      useDefaultWebhook,
      ...(trimmedWebhook !== ''
        ? { webhookUrl: trimmedWebhook }
        : clearSavedWebhook
          ? { webhookUrl: '' }
          : {}),
    })
  }

  return (
    <Card className="flex flex-col gap-0 overflow-hidden p-0">
      <CardHeader className="border-b border-separator px-4 py-3">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <CardTitle as="h2">Sniper settings</CardTitle>
            <CardDescription>Choose which events and scopes to record.</CardDescription>
          </div>
          {isDirty && (
            <Badge variant="outline" className="bg-warning text-warning-foreground">
              Unsaved
            </Badge>
          )}
        </div>
      </CardHeader>

      <CardContent className="p-4">
        <form onSubmit={handleSubmit} noValidate className="min-w-0 space-y-4">
          <fieldset disabled={saving} className="min-w-0 space-y-4">
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-muted-foreground">Event types</h3>
              <div className="divide-y divide-separator rounded-[3px] border border-separator">
                <div className="flex items-center justify-between gap-3 px-3 py-2">
                  <Label
                    htmlFor={`${idPrefix}-del`}
                    className="min-w-0 flex-1 text-xs font-medium text-foreground"
                  >
                    Track deleted messages
                  </Label>
                  <Switch
                    id={`${idPrefix}-del`}
                    size="sm"
                    checked={trackDeletes}
                    onCheckedChange={setTrackDeletes}
                    aria-label="Track deleted messages"
                    className="shrink-0"
                  />
                </div>
                <div className="flex items-center justify-between gap-3 px-3 py-2">
                  <Label
                    htmlFor={`${idPrefix}-edit`}
                    className="min-w-0 flex-1 text-xs font-medium text-foreground"
                  >
                    Track edited messages
                  </Label>
                  <Switch
                    id={`${idPrefix}-edit`}
                    size="sm"
                    checked={trackEdits}
                    onCheckedChange={setTrackEdits}
                    aria-label="Track edited messages"
                    className="shrink-0"
                  />
                </div>
                <div className="flex items-center justify-between gap-3 px-3 py-2">
                  <Label
                    htmlFor={`${idPrefix}-gp`}
                    className="min-w-0 flex-1 text-xs font-medium text-foreground"
                  >
                    Flag ghost pings
                  </Label>
                  <Switch
                    id={`${idPrefix}-gp`}
                    size="sm"
                    checked={trackGhostPings}
                    onCheckedChange={setTrackGhostPings}
                    aria-label="Flag ghost pings"
                    className="shrink-0"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-muted-foreground">Scope &amp; filters</h3>
              <div className="divide-y divide-separator rounded-[3px] border border-separator">
                <div className="flex items-center justify-between gap-3 px-3 py-2">
                  <Label
                    htmlFor={`${idPrefix}-dm`}
                    className="min-w-0 flex-1 text-xs font-medium text-foreground"
                  >
                    Direct messages
                  </Label>
                  <Switch
                    id={`${idPrefix}-dm`}
                    size="sm"
                    checked={trackDms}
                    onCheckedChange={setTrackDms}
                    aria-label="Track direct messages"
                    className="shrink-0"
                  />
                </div>
                <div className="flex items-center justify-between gap-3 px-3 py-2">
                  <Label
                    htmlFor={`${idPrefix}-guilds`}
                    className="min-w-0 flex-1 text-xs font-medium text-foreground"
                  >
                    Servers
                  </Label>
                  <Switch
                    id={`${idPrefix}-guilds`}
                    size="sm"
                    checked={trackGuilds}
                    onCheckedChange={setTrackGuilds}
                    aria-label="Track servers"
                    className="shrink-0"
                  />
                </div>
                <div className="flex items-center justify-between gap-3 px-3 py-2">
                  <Label
                    htmlFor={`${idPrefix}-bots`}
                    className="min-w-0 flex-1 text-xs font-medium text-foreground"
                  >
                    Ignore bots
                  </Label>
                  <Switch
                    id={`${idPrefix}-bots`}
                    size="sm"
                    checked={ignoreBots}
                    onCheckedChange={setIgnoreBots}
                    aria-label="Ignore bots"
                    className="shrink-0"
                  />
                </div>
                <div className="flex items-center justify-between gap-3 px-3 py-2">
                  <Label
                    htmlFor={`${idPrefix}-self`}
                    className="min-w-0 flex-1 text-xs font-medium text-foreground"
                  >
                    Ignore own messages
                  </Label>
                  <Switch
                    id={`${idPrefix}-self`}
                    size="sm"
                    checked={ignoreSelf}
                    onCheckedChange={setIgnoreSelf}
                    aria-label="Ignore own messages"
                    className="shrink-0"
                  />
                </div>
              </div>
            </div>

            <Separator />

            <div className="space-y-1">
              <Label htmlFor={`${idPrefix}-max-logs`} className="text-xs">
                Max logs ({MIN_MAX_LOGS}–{MAX_MAX_LOGS})
              </Label>
              <Input
                id={`${idPrefix}-max-logs`}
                type="number"
                min={MIN_MAX_LOGS}
                max={MAX_MAX_LOGS}
                step={1}
                value={maxLogsText}
                onChange={(event) => {
                  setMaxLogsText(event.target.value)
                  if (maxLogsError) setMaxLogsError(null)
                }}
                aria-invalid={Boolean(maxLogsError)}
                className="font-mono text-xs tabular-nums"
              />
              {maxLogsError ? (
                <p role="alert" className="text-xs text-destructive">
                  {maxLogsError}
                </p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Oldest entries roll off automatically once this cap is reached.
                </p>
              )}
            </div>

            {guilds.length > 0 && (
              <div className="min-w-0 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-medium text-foreground">
                    Server allowlist
                  </span>
                  <div className="flex items-center gap-1.5">
                    <span className="font-mono text-xs tabular-nums text-muted-foreground">
                      {guildIds.length === 0 ? 'All servers' : `${guildIds.length} selected`}
                    </span>
                    {guildIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => setGuildIds([])}
                        className="text-xs font-medium text-info underline-offset-2 hover:underline"
                      >
                        All
                      </button>
                    )}
                  </div>
                </div>

                {guilds.length > 6 && (
                  <div className="relative">
                    <SearchIcon
                      aria-hidden="true"
                      className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                    />
                    <Input
                      value={guildSearch}
                      onChange={(event) => setGuildSearch(event.target.value)}
                      placeholder="Filter servers…"
                      aria-label="Filter servers"
                      className="pl-8 text-xs"
                    />
                  </div>
                )}

                <ScrollArea className="max-h-40 rounded-[3px] border border-separator bg-background p-1.5">
                  <ul role="list" className="min-w-0 space-y-1">
                    {filteredGuilds.map((guild) => {
                      const selected = guildIds.includes(guild.id)
                      return (
                        <li key={guild.id} className="min-w-0">
                          <button
                            type="button"
                            onClick={() => toggleGuild(guild.id)}
                            aria-pressed={selected}
                            className={cn(
                              'flex w-full min-w-0 items-center justify-between gap-2 rounded-[3px] border px-2 py-1.5 text-left text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring',
                              selected
                                ? 'border-border bg-secondary font-semibold text-foreground'
                                : 'border-transparent text-muted-foreground hover:bg-secondary/50 hover:text-foreground',
                            )}
                          >
                            <span className="min-w-0 truncate">{guild.name}</span>
                            <span className="shrink-0 font-mono text-xs text-muted-foreground">
                              {selected ? 'On' : 'Off'}
                            </span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </ScrollArea>
                <p className="text-xs text-muted-foreground">
                  Leave unselected to monitor all servers.
                </p>
              </div>
            )}

            <div className="space-y-1">
              <Label htmlFor={`${idPrefix}-channels`} className="text-xs">
                Channel IDs allowlist (optional)
              </Label>
              <Input
                id={`${idPrefix}-channels`}
                value={channelIdsText}
                onChange={(event) => setChannelIdsText(event.target.value)}
                placeholder="123456789012345678, 987654321098765432"
                autoComplete="off"
                className="font-mono text-xs"
              />
              <p className="text-xs text-muted-foreground">
                Comma-separated channel IDs. Leave blank for all channels.
              </p>
            </div>

            <Separator />

            <div className="space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-0.5">
                  <Label
                    htmlFor={`${idPrefix}-webhook-on`}
                    className="block text-xs leading-snug font-semibold text-foreground"
                  >
                    Send captures to Discord webhook
                  </Label>
                  <p className="text-xs leading-relaxed text-muted-foreground">
                    Deleted messages, edits, and ghost pings are posted as embeds.
                  </p>
                </div>
                <Switch
                  id={`${idPrefix}-webhook-on`}
                  size="sm"
                  checked={webhookEnabled}
                  onCheckedChange={setWebhookEnabled}
                  aria-label="Send captures to Discord webhook"
                  className="shrink-0"
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor={`${idPrefix}-webhook-url`} className="text-xs">
                  Sniper webhook URL
                </Label>
                <Input
                  id={`${idPrefix}-webhook-url`}
                  type="url"
                  value={webhookUrlText}
                  onChange={(event) => {
                    setWebhookUrlText(event.target.value)
                    if (event.target.value.trim() !== '') setClearSavedWebhook(false)
                    if (webhookError) setWebhookError(null)
                  }}
                  placeholder={
                    config.hasCustomWebhook
                      ? 'Paste a new URL to replace the saved webhook'
                      : 'https://discord.com/api/webhooks/…'
                  }
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={Boolean(webhookError)}
                  className="font-mono text-xs"
                />
                {webhookError ? (
                  <p role="alert" className="text-xs text-destructive">
                    {webhookError}
                  </p>
                ) : config.hasCustomWebhook ? (
                  <div className="space-y-1">
                    <p className="break-all font-mono text-xs leading-snug text-muted-foreground">
                      {clearSavedWebhook
                        ? 'Saved webhook will be removed on save.'
                        : `Saved: ${config.webhookPreview}`}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        setClearSavedWebhook((prev) => !prev)
                        setWebhookUrlText('')
                        setWebhookError(null)
                      }}
                      className="text-xs font-medium text-info underline-offset-2 hover:underline"
                    >
                      {clearSavedWebhook ? 'Keep saved webhook' : 'Remove saved webhook'}
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">
                    Discord webhook URLs only. The token is stored on the server and never shown again.
                  </p>
                )}
              </div>

              <div className="flex items-center justify-between gap-3 rounded-[3px] border border-separator px-3 py-2">
                <Label
                  htmlFor={`${idPrefix}-webhook-default`}
                  className="min-w-0 flex-1 text-xs leading-snug font-medium text-foreground"
                >
                  Use server .env webhook as fallback
                </Label>
                <Switch
                  id={`${idPrefix}-webhook-default`}
                  size="sm"
                  checked={useDefaultWebhook}
                  disabled={!config.hasDefaultWebhook}
                  onCheckedChange={setUseDefaultWebhook}
                  aria-label="Use server .env webhook as fallback"
                  className="shrink-0"
                />
              </div>
              {!config.hasDefaultWebhook && (
                <p className="text-xs text-muted-foreground">
                  No default WEBHOOK is configured in the server .env.
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={saving || testingWebhook || isDirty}
                  onClick={onTestWebhook}
                >
                  {testingWebhook ? (
                    <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
                  ) : (
                    <SendIcon aria-hidden="true" className="size-3.5" />
                  )}
                  Send test message
                </Button>
                {isDirty && (
                  <span className="text-xs text-muted-foreground">Save settings first.</span>
                )}
              </div>
            </div>
          </fieldset>

          <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
            {isDirty && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={saving}
                onClick={resetForm}
              >
                <RotateCcwIcon aria-hidden="true" className="size-3.5" />
                Discard
              </Button>
            )}
            <Button type="submit" size="sm" disabled={saving || !isDirty}>
              {saving && <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />}
              Save settings
            </Button>
          </div>
        </form>
      </CardContent>
      <UnsavedChangesDialog prompt={unsavedPrompt} />
    </Card>
  )
}
