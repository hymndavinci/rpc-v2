import { useState } from 'react'
import type { FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { LoaderCircleIcon } from 'lucide-react'
import { toast } from '@heroui/react'

import type { EntityMatch } from '@/api/commands'
import { getErrorMessage } from '@/lib/errors'
import { useSession } from '@/api/session'
import {
  welcomerQueryKey,
  saveWelcomerSetup,
  type GuildOption,
  type WelcomerConfig,
  type WelcomerSetup,
} from '@/api/welcomer'
import { EntityField } from '@/components/commands/entity-validator'
import { WelcomerGuildSelect } from '@/components/welcomer/welcomer-guild-select'
import { normalizeHexColor } from '@/components/welcomer/welcomer-color'
import {
  TextColorField,
  WelcomeMessageField,
  WelcomeTypeTabs,
} from '@/components/welcomer/welcomer-fields'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'

interface WelcomerSetupDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  initial?: WelcomerSetup | null
  guilds: GuildOption[]
  defaultConfig: WelcomerConfig
  configuredGuildIds: string[]
}

/**
 * Add / edit a per-server welcome setup. The backend only has an `add`
 * action keyed by guild, so editing re-saves over the existing setup.
 */
export function WelcomerSetupDialog({
  open,
  onOpenChange,
  initial,
  guilds,
  defaultConfig,
  configuredGuildIds,
}: WelcomerSetupDialogProps) {
  const queryClient = useQueryClient()
  const { data: session } = useSession()
  const activeAccount = session?.status === 'authenticated' ? session.data.activeAccount : null
  const isEditing = initial !== null && initial !== undefined

  const [guildId, setGuildId] = useState('')
  const [channelMatch, setChannelMatch] = useState<EntityMatch | null>(null)
  const [channelInput, setChannelInput] = useState('')
  const [clearSignal, setClearSignal] = useState(0)
  const [welcomeType, setWelcomeType] = useState(defaultConfig.welcomeType)
  const [textcolor, setTextcolor] = useState(normalizeHexColor(defaultConfig.textcolor))
  const [textMessage, setTextMessage] = useState(defaultConfig.textMessage)
  const [cardMessage, setCardMessage] = useState(defaultConfig.cardMessage)
  const [background, setBackground] = useState('custom')

  const [prevSyncKey, setPrevSyncKey] = useState<{
    open: boolean
    initial: WelcomerSetup | null | undefined
  }>({ open: false, initial })

  if (open !== prevSyncKey.open || (open && initial !== prevSyncKey.initial)) {
    setPrevSyncKey({ open, initial })
    if (open) {
      setGuildId(initial?.guildId ?? '')
      setChannelMatch(null)
      setChannelInput('')
      setClearSignal((current) => current + 1)
      setWelcomeType(initial?.welcomeType ?? defaultConfig.welcomeType)
      setTextcolor(normalizeHexColor(initial?.textcolor ?? defaultConfig.textcolor))
      setTextMessage(initial?.textMessage ?? defaultConfig.textMessage)
      setCardMessage(initial?.cardMessage ?? defaultConfig.cardMessage)
      setBackground(initial?.background || 'custom')
    }
  }

  // Empty field in edit mode keeps the stored channel; typing requires a valid match.
  const replacingChannel = channelInput.trim() !== ''
  const channelId = channelMatch?.id ?? initial?.channelId ?? ''
  const canSubmit =
    guildId !== '' && channelId !== '' && !(replacingChannel && channelMatch === null)

  const mutation = useMutation({
    mutationFn: () =>
      saveWelcomerSetup({
        guildId,
        channelId,
        template: initial?.template || 'custom',
        background: background.trim() === '' ? 'custom' : background.trim(),
        textcolor: normalizeHexColor(textcolor),
        welcomeType,
        textMessage,
        cardMessage,
      }),
    onMutate: () => ({ targetAccount: activeAccount }),
    onSuccess: async (_data, _vars, context) => {
      const targetAccount = context?.targetAccount ?? activeAccount
      await queryClient.invalidateQueries({ queryKey: welcomerQueryKey(targetAccount) })
      toast.success(isEditing ? 'Welcome setup updated' : 'Welcome setup added')
      onOpenChange(false)
    },
    onError: (error) => toast.danger(getErrorMessage(error, 'Could not save the setup.')),
  })

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault()
    if (canSubmit) mutation.mutate()
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{isEditing ? `Edit ${initial?.guildName}` : 'Add welcome setup'}</DialogTitle>
          <DialogDescription>
            One greeting setup per server; saving again for the same server replaces it.
          </DialogDescription>
        </DialogHeader>

        <form noValidate className="space-y-4" onSubmit={handleSubmit}>
          <section aria-label="Destination" className="space-y-4">
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Destination
            </p>
            <WelcomerGuildSelect
              value={guildId}
              onChange={setGuildId}
              guilds={guilds}
              configuredGuildIds={configuredGuildIds}
              exemptGuildId={initial?.guildId}
              disabled={mutation.isPending || isEditing}
            />

            {/* Capture raw typing so edit mode can keep the stored channel. */}
            <div onInput={(event) => setChannelInput((event.target as HTMLInputElement).value)}>
              <EntityField
                kind="channel"
                label={isEditing ? 'Replace channel' : 'Channel ID'}
                placeholder={
                  isEditing ? `Current: #${initial?.channelName}` : 'e.g. 123456789012345678'
                }
                hint={isEditing ? 'Leave empty to keep the current channel.' : undefined}
                disabled={mutation.isPending}
                clearSignal={clearSignal}
                onResolved={setChannelMatch}
              />
            </div>
          </section>

          <Separator />

          <section aria-label="Greeting style" className="space-y-4">
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Greeting style
            </p>
            <div className="grid gap-4 sm:grid-cols-[auto_1fr] sm:items-start">
              <div className="space-y-2">
                <p className="text-[13px] font-medium">Welcome type</p>
                <WelcomeTypeTabs value={welcomeType} onValueChange={setWelcomeType} />
              </div>
              <TextColorField value={textcolor} onChange={setTextcolor} disabled={mutation.isPending} />
            </div>

            {welcomeType === 'card' && (
              <div className="space-y-2">
                <Label htmlFor="welcomer-background" className="text-[13px]">Background image URL or path</Label>
                <Input
                  id="welcomer-background"
                  value={background}
                  placeholder="custom"
                  autoComplete="off"
                  disabled={mutation.isPending}
                  onChange={(event) => setBackground(event.target.value)}
                />
                <p className="text-xs text-muted-foreground">
                  Rendering uses the bot&apos;s welcome.jpg file.
                </p>
              </div>
            )}
          </section>

          <Separator />

          <section aria-label="Message" className="space-y-4">
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Message
            </p>
            {welcomeType === 'text' ? (
              <WelcomeMessageField
                mode="text"
                value={textMessage}
                onChange={setTextMessage}
                disabled={mutation.isPending}
              />
            ) : (
              <WelcomeMessageField
                mode="card"
                value={cardMessage}
                onChange={setCardMessage}
                disabled={mutation.isPending}
              />
            )}
          </section>

          <DialogFooter>
            <Button type="submit" disabled={!canSubmit || mutation.isPending}>
              {mutation.isPending && <LoaderCircleIcon aria-hidden="true" className="animate-spin" />}
              {isEditing ? 'Save changes' : 'Add setup'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
