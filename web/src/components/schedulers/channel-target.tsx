interface ChannelTargetProps {
  channelId: string
  channelName?: string
  guildName?: string
}

/**
 * Scheduler target cell: the resolved `#channel (server)` when the backend
 * enriches the job, falling back to the raw channel ID when it does not.
 */
export function ChannelTarget({ channelId, channelName, guildName }: ChannelTargetProps) {
  if (!channelName) {
    return <span className="font-mono text-xs font-medium">{channelId}</span>
  }
  return (
    <span className="block min-w-0">
      <span className="block truncate text-sm font-medium">#{channelName}</span>
      <span
        className="block truncate font-mono text-xs text-muted-foreground"
        title={guildName ? `${guildName} · ${channelId}` : channelId}
      >
        {guildName ?? channelId}
      </span>
    </span>
  )
}
