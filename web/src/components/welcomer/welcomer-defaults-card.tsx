import { useEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { ImageIcon, LoaderCircleIcon, RotateCcwIcon, TriangleAlertIcon } from 'lucide-react'
import { toast } from '@heroui/react'

import { getErrorMessage } from '@/api/commands'
import { useSession } from '@/api/session'
import {
  welcomerQueryKey,
  saveWelcomerConfig,
  type WelcomerConfig,
} from '@/api/welcomer'
import {
  TextColorField,
  WelcomeMessageField,
  WelcomeTypeTabs,
} from '@/components/welcomer/welcomer-fields'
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
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { useUnsavedChanges } from '@/hooks/use-unsaved-changes'

interface WelcomerDefaultsCardProps {
  config: WelcomerConfig
  /** Number of server setups the save will overwrite. */
  setupCount: number
}

/**
 * Global greeting defaults. Saving pushes the values into every existing
 * server setup via the backend's `saveConfig` action — so it asks for
 * confirmation naming the affected servers.
 */
export function WelcomerDefaultsCard({ config, setupCount }: WelcomerDefaultsCardProps) {
  const queryClient = useQueryClient()
  const { data: session } = useSession()
  const activeAccount = session?.status === 'authenticated' ? session.data.activeAccount : null
  const [welcomeType, setWelcomeType] = useState(config.welcomeType)
  const [textcolor, setTextcolor] = useState(config.textcolor)
  const [textMessage, setTextMessage] = useState(config.textMessage)
  const [cardMessage, setCardMessage] = useState(config.cardMessage)
  const [confirmOpen, setConfirmOpen] = useState(false)
  // Last server-side config seen; the resync below then only applies real
  // remote changes instead of clobbering in-progress edits on every refetch.
  const serverSnapshotRef = useRef<WelcomerConfig | null>(null)

  useEffect(() => {
    const seen = serverSnapshotRef.current
    serverSnapshotRef.current = config
    if (seen === null) {
      setWelcomeType(config.welcomeType)
      setTextcolor(config.textcolor)
      setTextMessage(config.textMessage)
      setCardMessage(config.cardMessage)
      return
    }
    if (config.welcomeType !== seen.welcomeType) setWelcomeType(config.welcomeType)
    if (config.textcolor !== seen.textcolor) setTextcolor(config.textcolor)
    if (config.textMessage !== seen.textMessage) setTextMessage(config.textMessage)
    if (config.cardMessage !== seen.cardMessage) setCardMessage(config.cardMessage)
  }, [config])

  // Dirty against the current server-side config (a value comparison; the
  // snapshot ref is only for the resync effect below, not for render).
  const isDirty =
    welcomeType !== config.welcomeType ||
    textcolor !== config.textcolor ||
    textMessage !== config.textMessage ||
    cardMessage !== config.cardMessage

  useUnsavedChanges(isDirty)

  const handleDiscard = () => {
    setWelcomeType(config.welcomeType)
    setTextcolor(config.textcolor)
    setTextMessage(config.textMessage)
    setCardMessage(config.cardMessage)
  }

  const mutation = useMutation({
    mutationFn: () => saveWelcomerConfig({ textcolor, welcomeType, textMessage, cardMessage }),
    onMutate: () => ({ targetAccount: activeAccount }),
    onSuccess: async (_data, _vars, context) => {
      const targetAccount = context?.targetAccount ?? activeAccount
      await queryClient.invalidateQueries({ queryKey: welcomerQueryKey(targetAccount) })
      toast.success('Greeting defaults saved')
    },
    onError: (error) => toast.danger(getErrorMessage(error, 'Could not save the defaults.')),
  })

  const handleSave = () => {
    // Nothing to overwrite when no server is configured: save directly.
    if (setupCount === 0) {
      mutation.mutate()
      return
    }
    setConfirmOpen(true)
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Greeting defaults</CardTitle>
        <CardDescription>Applied to every server setup on save.</CardDescription>
        {isDirty && (
          <CardAction>
            <Badge variant="outline" className="border-warning/60 bg-warning/10 text-warning">
              Unsaved
            </Badge>
          </CardAction>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <p className="text-[13px] font-medium">Welcome type</p>
          <WelcomeTypeTabs value={welcomeType} onValueChange={setWelcomeType} />
        </div>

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

        <TextColorField value={textcolor} onChange={setTextcolor} disabled={mutation.isPending} />

        {welcomeType === 'card' && (
          <p className="flex items-center gap-2 text-xs text-muted-foreground">
            <ImageIcon aria-hidden="true" className="size-3.5" />
            Card background: drop a welcome.jpg into the bot&apos;s data folder.
          </p>
        )}
      </CardContent>
      <CardFooter className="flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={handleSave} disabled={mutation.isPending || !isDirty}>
          {mutation.isPending && <LoaderCircleIcon aria-hidden="true" className="animate-spin" />}
          Save defaults
        </Button>
        {isDirty && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={mutation.isPending}
            onClick={handleDiscard}
          >
            <RotateCcwIcon aria-hidden="true" />
            Discard
          </Button>
        )}
      </CardFooter>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent size="sm">
          <AlertDialogHeader>
            <AlertDialogMedia>
              <TriangleAlertIcon aria-hidden="true" />
            </AlertDialogMedia>
            <AlertDialogTitle>
              Apply to {setupCount} server setup{setupCount === 1 ? '' : 's'}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Saving overwrites the greeting type, message and text color on
              every configured server, replacing any per-server customization.
              This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => mutation.mutate()} disabled={mutation.isPending}>
              {mutation.isPending && (
                <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
              )}
              Apply to all servers
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}
