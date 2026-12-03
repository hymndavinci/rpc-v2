const DISCORD_HOSTS = new Set([
  'discord.com',
  'ptb.discord.com',
  'canary.discord.com',
  'discordapp.com',
])

export function isSafeDiscordLink(link: string | undefined): link is string {
  if (!link) return false
  try {
    const parsed = new URL(link)
    return parsed.protocol === 'https:' && DISCORD_HOSTS.has(parsed.hostname)
  } catch {
    return false
  }
}
