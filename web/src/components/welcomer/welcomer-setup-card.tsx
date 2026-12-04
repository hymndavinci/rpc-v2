import type { WelcomerSetup } from '@/api/welcomer'
import { ConfirmDeleteButton } from '@/components/commands/confirm-delete-button'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { PencilIcon } from 'lucide-react'

interface WelcomerSetupCardProps {
  setup: WelcomerSetup
  pending?: boolean
  onEdit: () => void
  onDelete: () => void
}

/** One server's welcome setup summary with edit and remove actions. */
export function WelcomerSetupCard({ setup, pending = false, onEdit, onDelete }: WelcomerSetupCardProps) {
  const preview =
    setup.welcomeType === 'text' ? setup.textMessage : setup.cardMessage.replace(/\n/g, ' · ')

  return (
    <Card>
      <CardContent className="flex items-start gap-3">
        <img
          src={setup.icon ?? 'https://cdn.discordapp.com/embed/avatars/0.png'}
          alt=""
          loading="lazy"
          className="size-9 shrink-0 rounded-[3px] border border-separator object-cover"
        />
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="truncate font-semibold text-foreground">{setup.guildName}</span>
            <Badge variant="outline">
              {setup.welcomeType === 'text' ? 'Text' : 'Card'}
            </Badge>
          </p>
          <p className="mt-1 truncate font-mono text-xs text-muted-foreground">
            #{setup.channelName} · {setup.channelId}
          </p>
          <p className="mt-2 line-clamp-2 break-words text-[13px] leading-relaxed">{preview}</p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`Edit ${setup.guildName} setup`}
            onClick={onEdit}
          >
            <PencilIcon aria-hidden="true" />
          </Button>
          <ConfirmDeleteButton
            itemLabel={`the ${setup.guildName} setup`}
            description="New members will no longer be greeted in this server."
            pending={pending}
            onConfirm={onDelete}
          />
        </div>
      </CardContent>
    </Card>
  )
}
