import { useEffect, useRef } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { LoaderCircleIcon, RotateCcwIcon, SaveIcon } from 'lucide-react'
import { useForm } from 'react-hook-form'
import { toast } from '@heroui/react'

import { fetchRpcConfig, rpcQueryKey, saveRpcConfig } from '@/api/rpc'
import { useSession } from '@/api/session'
import { getErrorMessage } from '@/lib/errors'
import { ErrorState } from '@/components/commands/list-states'
import { PageHeader } from '@/components/commands/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Form } from '@/components/ui/form'
import { Skeleton } from '@/components/ui/skeleton'
import { UnsavedChangesDialog } from '@/components/ui/unsaved-changes-dialog'
import { useUnsavedChanges } from '@/hooks/use-unsaved-changes'

import { RpcAssets } from '@/components/rpc/rpc-assets'
import { RpcButtonFields } from '@/components/rpc/rpc-button-fields'
import { RpcFormFields } from '@/components/rpc/rpc-form'
import { RpcPresets } from '@/components/rpc/rpc-presets'
import { RpcPreview } from '@/components/rpc/rpc-preview'
import { RpcSpoofFields } from '@/components/rpc/rpc-spoof-fields'
import { RpcTimeFields } from '@/components/rpc/rpc-time-fields'
import { EMPTY_RPC_FORM, toFormValues, toRpcConfig, type RpcFormValues } from '@/components/rpc/rpc-types'

function RpcPageSkeleton() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading Rich Presence editor">
      <PageHeader title="Rich Presence (RPC)" description="Loading the saved presence configuration…" />
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="space-y-4">
          {Array.from({ length: 3 }, (_, index) => (
            <Card key={index}>
              <CardContent className="space-y-3 pt-4">
                <Skeleton className="h-4 w-32" />
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-full" />
                <Skeleton className="h-9 w-2/3" />
              </CardContent>
            </Card>
          ))}
        </div>
        <div className="space-y-4">
          <Card>
            <CardContent className="pt-4">
              <Skeleton className="h-40 w-full" />
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <Skeleton className="h-24 w-full" />
            </CardContent>
          </Card>
        </div>
      </div>
    </div>
  )
}

const SAVE_SHORTCUT_LABEL =
  typeof navigator !== 'undefined' && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent)
    ? '⌘S'
    : 'Ctrl+S'

/**
 * `/commands/rpc` — full presence editor. One react-hook-form instance spans
 * every section card; the preview and presets read it through form context.
 */
export function RpcPage() {
  const queryClient = useQueryClient()
  const { data: session } = useSession()
  const activeAccount = session?.status === 'authenticated' ? session.data.activeAccount : null
  const query = useQuery({
    queryKey: rpcQueryKey(activeAccount),
    queryFn: ({ signal }) => fetchRpcConfig({ signal }),
  })

  const form = useForm<RpcFormValues>({ defaultValues: EMPTY_RPC_FORM })
  const hydratedRef = useRef<{ account: number | null; updatedAt: number } | null>(null)
  const isDirty = form.formState.isDirty

  const unsavedPrompt = useUnsavedChanges(isDirty)

  useEffect(() => {
    const prev = hydratedRef.current
    const accountChanged = prev === null || prev.account !== activeAccount
    if (!query.data) {
      if (accountChanged && prev !== null) {
        hydratedRef.current = { account: activeAccount, updatedAt: 0 }
        form.reset(EMPTY_RPC_FORM)
      }
      return
    }
    const dataUpdated = prev !== null && prev.updatedAt !== query.dataUpdatedAt
    if (accountChanged || (dataUpdated && !form.formState.isDirty)) {
      hydratedRef.current = { account: activeAccount, updatedAt: query.dataUpdatedAt }
      form.reset(toFormValues(query.data))
    }
  }, [activeAccount, query.data, query.dataUpdatedAt, form])

  const saveMutation = useMutation({
    mutationFn: saveRpcConfig,
    onMutate: () => ({ targetAccount: activeAccount }),
    onSuccess: async (_data, savedConfig, context) => {
      const targetAccount = context?.targetAccount ?? activeAccount
      if (targetAccount === activeAccount) {
        form.reset(toFormValues(savedConfig))
      }
      await queryClient.invalidateQueries({ queryKey: rpcQueryKey(targetAccount) })
      toast.success('Presence saved')
    },
    onError: (error) => toast.danger(getErrorMessage(error, 'Could not save the presence.')),
  })

  const saveShortcutRef = useRef<() => void>(() => {})
  useEffect(() => {
    saveShortcutRef.current = () => {
      if (form.formState.isDirty && !saveMutation.isPending) {
        void form.handleSubmit((values) => saveMutation.mutate(toRpcConfig(values)))()
      }
    }
  })

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        saveShortcutRef.current()
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [])

  if (query.isPending) return <RpcPageSkeleton />
  if (query.isError) {
    return (
      <div className="space-y-4">
        <PageHeader title="Rich Presence (RPC)" />
        <ErrorState error={query.error} onRetry={() => void query.refetch()} />
      </div>
    )
  }

  const onSubmit = form.handleSubmit((values) => saveMutation.mutate(toRpcConfig(values)))

  return (
    <div className="space-y-4">
      <PageHeader
        title="Rich Presence (RPC)"
        description="Customize the activity status shown on Discord: details, timestamps, images, buttons and spoofing."
      />

      <Form {...form}>
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
          <form onSubmit={onSubmit} className="space-y-4" aria-label="Rich Presence configuration">
            <RpcFormFields />
            <RpcTimeFields />
            <RpcAssets />
            <RpcButtonFields />
            <RpcSpoofFields />

            {isDirty && (
              <div
                role="region"
                aria-label="Unsaved changes"
                className="sticky bottom-4 z-10 flex flex-wrap items-center justify-end gap-3 rounded-lg border border-warning/60 bg-default/95 p-3 shadow-md backdrop-blur-sm"
              >
                <div className="mr-auto flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className="border-warning/60 bg-warning/10 text-warning">
                    Unsaved changes
                  </Badge>
                  <p className="text-xs text-muted-foreground">
                    Press {SAVE_SHORTCUT_LABEL} to save and apply the presence immediately.
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={saveMutation.isPending}
                  onClick={() => form.reset()}
                >
                  <RotateCcwIcon aria-hidden="true" />
                  Discard
                </Button>
                <Button type="submit" size="sm" disabled={saveMutation.isPending}>
                  {saveMutation.isPending ? (
                    <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
                  ) : (
                    <SaveIcon aria-hidden="true" />
                  )}
                  Save
                </Button>
              </div>
            )}
          </form>

          <aside className="space-y-4 xl:sticky top-16">
            <RpcPreview />
            <RpcPresets />
          </aside>
        </div>
      </Form>
      <UnsavedChangesDialog prompt={unsavedPrompt} />
    </div>
  )
}
