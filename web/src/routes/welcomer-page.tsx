import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { PlusIcon } from 'lucide-react'
import { toast } from '@heroui/react'

import { getErrorMessage } from '@/lib/errors'
import { useSession } from '@/api/session'
import {
  welcomerGuildsQueryKey,
  welcomerQueryKey,
  fetchGuilds,
  fetchWelcomer,
  removeWelcomerSetup,
  type WelcomerConfig,
  type WelcomerSetup,
} from '@/api/welcomer'
import { PageHeader } from '@/components/commands/page-header'
import {
  ErrorState,
  ListStates,
  TableSkeleton,
} from '@/components/commands/list-states'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { WelcomerDefaultsCard } from '@/components/welcomer/welcomer-defaults-card'
import { WelcomerSetupCard } from '@/components/welcomer/welcomer-setup-card'
import { WelcomerSetupDialog } from '@/components/welcomer/welcomer-setup-dialog'

/**
 * Per-server welcome greeter. GET /api/welcomer returns enriched setups plus
 * global config; add/remove/saveConfig go through POST with an `action` field.
 */

/**
 * Stable fallback so WelcomerSetupDialog's seed effect (keyed on
 * `defaultConfig` identity) cannot loop while the query is still pending.
 */const FALLBACK_DEFAULT_CONFIG: WelcomerConfig = {
  textcolor: '#ffffff',
  welcomeType: 'card',
  textMessage: '',
  cardMessage: '',
}

export function WelcomerPage() {
  const queryClient = useQueryClient()
  const { data: session } = useSession()
  const activeAccount = session?.status === 'authenticated' ? session.data.activeAccount : null
  const welcomerQuery = useQuery({
    queryKey: welcomerQueryKey(activeAccount),
    queryFn: fetchWelcomer,
  })
  const guildsQuery = useQuery({
    queryKey: welcomerGuildsQueryKey(activeAccount),
    queryFn: fetchGuilds,
  })

  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<WelcomerSetup | null>(null)

  const prevAccountRef = useRef(activeAccount)
  useEffect(() => {
    if (prevAccountRef.current !== activeAccount) {
      prevAccountRef.current = activeAccount
      setEditing(null)
      setDialogOpen(false)
    }
  }, [activeAccount])

  const setups = welcomerQuery.data?.setups ?? []
  const configuredGuildIds = useMemo(
    () => welcomerQuery.data?.setups.map((setup) => setup.guildId) ?? [],
    [welcomerQuery.data],
  )

  const removeMutation = useMutation({
    mutationFn: removeWelcomerSetup,
    onMutate: () => ({ targetAccount: activeAccount }),
    onSuccess: async (_data, _vars, context) => {
      const targetAccount = context?.targetAccount ?? activeAccount
      await queryClient.invalidateQueries({ queryKey: welcomerQueryKey(targetAccount) })
      toast.success('Welcome setup removed')
    },
    onError: (error) => toast.danger(getErrorMessage(error, 'Could not remove the setup.')),
  })

  const openAdd = () => {
    setEditing(null)
    setDialogOpen(true)
  }

  const openEdit = (setup: WelcomerSetup) => {
    setEditing(setup)
    setDialogOpen(true)
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Welcomer"
        description="Greet new members with a custom text message or an image card."
        actions={
          <Button
            size="sm"
            onClick={openAdd}
            disabled={welcomerQuery.isPending || welcomerQuery.isError}
          >
            <PlusIcon aria-hidden="true" />
            Add setup
          </Button>
        }
      />

      {welcomerQuery.isPending ? (
        <TableSkeleton rows={3} label="Loading welcomer setup" />
      ) : welcomerQuery.isError ? (
        <ErrorState error={welcomerQuery.error} onRetry={() => void welcomerQuery.refetch()} />
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
            <div className="lg:col-span-4 lg:sticky top-16 lg:self-start">
              <WelcomerDefaultsCard
                config={welcomerQuery.data.config}
                setupCount={setups.length}
              />
            </div>

            <div className="lg:col-span-8">
              <section aria-label="Server setups" className="space-y-3">
                <h2 className="flex items-center gap-2 text-sm font-semibold tracking-tight text-foreground">
                  Server setups
                  <Badge variant="secondary">{setups.length}</Badge>
                </h2>
                <ListStates
                  isLoading={false}
                  isEmpty={setups.length === 0}
                  emptyTitle="No servers configured"
                  emptyDescription="Add a setup so new members get welcomed."
                  emptyAction={
                    <Button variant="outline" size="sm" onClick={openAdd}>
                      <PlusIcon aria-hidden="true" />
                      Add setup
                    </Button>
                  }
                >
                  <div className="grid gap-3 lg:grid-cols-2">
                    {setups.map((setup) => (
                      <WelcomerSetupCard
                        key={setup.guildId}
                        setup={setup}
                        pending={removeMutation.isPending}
                        onEdit={() => openEdit(setup)}
                        onDelete={() => removeMutation.mutate(setup.guildId)}
                      />
                    ))}
                  </div>
                </ListStates>
              </section>
            </div>
          </div>
        </>
      )}

      <WelcomerSetupDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        initial={editing}
        guilds={guildsQuery.data ?? []}
        defaultConfig={welcomerQuery.data?.config ?? FALLBACK_DEFAULT_CONFIG}
        configuredGuildIds={configuredGuildIds}
      />
    </div>
  )
}
