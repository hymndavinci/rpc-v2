import type { GuildOption } from '@/api/welcomer'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

interface WelcomerGuildSelectProps {
  value: string
  onChange: (value: string) => void
  guilds: GuildOption[]
  configuredGuildIds: string[]
  /** The guild being edited stays selectable although it is configured. */
  exemptGuildId?: string
  disabled?: boolean
}

/** Server picker that blocks servers which already have a welcome setup. */
export function WelcomerGuildSelect({
  value,
  onChange,
  guilds,
  configuredGuildIds,
  exemptGuildId,
  disabled = false,
}: WelcomerGuildSelectProps) {
  const isEmpty = guilds.length === 0

  return (
    <div className="space-y-2">
      <Label htmlFor="welcomer-guild" className="text-[13px]">Server</Label>
      <Select value={value} onValueChange={onChange} disabled={disabled || isEmpty}>
        <SelectTrigger id="welcomer-guild" className="w-full" aria-label="Server">
          <SelectValue placeholder={isEmpty ? 'No servers available' : 'Pick a server'} />
        </SelectTrigger>
        <SelectContent className="max-h-56">
          {guilds.map((guild) => {
            const configured =
              configuredGuildIds.includes(guild.id) && guild.id !== exemptGuildId
            return (
              <SelectItem key={guild.id} value={guild.id} disabled={configured}>
                {guild.name}
                {configured ? ' (configured)' : ''}
              </SelectItem>
            )
          })}
        </SelectContent>
      </Select>
    </div>
  )
}
