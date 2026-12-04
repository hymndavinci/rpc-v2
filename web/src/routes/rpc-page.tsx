import { useEffect, useRef } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowDownIcon,
  EyeIcon,
  LoaderCircleIcon,
  PowerIcon,
  RotateCcwIcon,
  SaveIcon,
} from 'lucide-react'
import { useForm, useFormContext, useWatch } from 'react-hook-form'
import { toast } from '@heroui/react'

import { fetchRpcConfig, rpcQueryKey, saveRpcConfig } from '@/api/rpc'
import { useSession } from '@/api/session'
import { getErrorMessage } from '@/lib/errors'
import { ErrorState } from '@/components/commands/list-states'
import { PageHeader } from '@/components/commands/page-header'
import { Button } from '@/components/ui/button'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Form } from '@/components/ui/form'
import { Skeleton } from '@/components/ui/skeleton'
import { StatusPill } from '@/components/ui/status-badge'
import { UnsavedChangesDialog } from '@/components/ui/unsaved-changes-dialog'
import { useSaveShortcut } from '@/hooks/use-save-shortcut'
import { useUnsavedChanges } from '@/hooks/use-unsaved-changes'

import { RpcAssets } from '@/components/rpc/rpc-assets'
import { RpcButtonFields } from '@/components/rpc/rpc-button-fields'
import { RpcFormFields } from '@/components/rpc/rpc-form'
import { RpcPresets } from '@/components/rpc/rpc-presets'
import { RpcPreview } from '@/components/rpc/rpc-preview'
import { RpcSpoofFields } from '@/components/rpc/rpc-spoof-fields'
import { RpcTimeFields } from '@/components/rpc/rpc-time-fields'
import { EMPTY_RPC_FORM, gameSpoofLabel, toFormValues, toRpcConfig, type RpcFormValues } from '@/components/rpc/rpc-types'

function RpcPageSkeleton() {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading Rich Presence editor">
      <PageHeader title="Rich Presence (RPC)" description="Loading the saved presence configuration…" />
      <div className="grid items-start gap-6 xl:grid-cols-12">
        <div className="min-w-0 space-y-4 xl:col-span-7">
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
        <div className="min-w-0 space-y-4 xl:col-span-5">
          <Card>
            <CardContent className="pt-4">
              <Skeleton className="h-48 w-full" />
            </CardContent>
          </Card>
          <Card>
            <CardContent className="pt-4">
              <Skeleton className="h-28 w-full" />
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

function RpcCompactPreviewStrip({ onJump }: { onJump: () => void }) {
  const { control } = useFormContext<RpcFormValues>()
  const [enabled, gameSpoofing, selectedGame, name] = useWatch({
    control,
    name: ['enabled', 'gameSpoofing', 'selectedGame', 'name'],
  })

  const displayTitle = gameSpoofing
    ? gameSpoofLabel(selectedGame ?? 'none')
    : name?.trim() || 'bunnyjellycat'

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[4px] border border-border bg-card px-4 py-3 shadow-[0_1px_2px_rgba(17,19,21,0.05)] xl:hidden">
      <div className="flex min-w-0 items-center gap-2.5">
        <StatusPill
          tone={enabled ? 'online' : 'offline'}
          label={enabled ? 'Live' : 'Draft'}
          pulse={enabled}
        />
        <div className="min-w-0">
          <p className="text-xs font-medium text-muted-foreground">Preview target</p>
          <p className="truncate font-heading text-sm font-semibold text-foreground">{displayTitle}</p>
        </div>
      </div>
      <Button type="button" variant="outline" size="sm" onClick={onJump}>
        <EyeIcon aria-hidden="true" />
        Preview
        <ArrowDownIcon aria-hidden="true" />
      </Button>
    </div>
  )
}

function RpcQuickActionsCard({
  isDirty,
  isPending,
  onSave,
  onDiscard,
}: {
  isDirty: boolean
  isPending: boolean
  onSave: () => void
  onDiscard: () => void
}) {
  const { control, setValue } = useFormContext<RpcFormValues>()
  const enabled = useWatch({ control, name: 'enabled' }) === true

  return (
    <Card className="gap-0 overflow-hidden p-0">
      <CardHeader className="border-b border-separator bg-secondary/50 px-4 py-3">
        <CardTitle>Quick actions</CardTitle>
        <CardAction>
          <StatusPill
            tone={isDirty ? 'idle' : 'online'}
            label={isDirty ? 'Unsaved' : 'Synced'}
          />
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-3 p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="flex-1"
            disabled={isPending}
            onClick={() => setValue('enabled', !enabled, { shouldDirty: true })}
          >
            <PowerIcon aria-hidden="true" />
            {enabled ? 'Disable RPC' : 'Enable RPC'}
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!isDirty || isPending}
            onClick={onDiscard}
          >
            <RotateCcwIcon aria-hidden="true" />
            Discard
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!isDirty || isPending}
            onClick={onSave}
          >
            {isPending ? (
              <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
            ) : (
              <SaveIcon aria-hidden="true" />
            )}
            Save
          </Button>
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-separator pt-2.5 text-xs text-muted-foreground">
          <span>Apply changes immediately to Discord</span>
          <kbd className="rounded-[3px] border border-border bg-secondary px-1.5 py-0.5 font-mono text-xs font-medium text-foreground">
            {SAVE_SHORTCUT_LABEL}
          </kbd>
        </div>
      </CardContent>
    </Card>
  )
}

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
  const previewDeckRef = useRef<HTMLElement>(null)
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

  useSaveShortcut(isDirty && !saveMutation.isPending, () => {
    void form.handleSubmit((values) => saveMutation.mutate(toRpcConfig(values)))()
  })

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
  const jumpToPreview = () => {
    previewDeckRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Rich Presence (RPC)"
        description="Customize the activity status shown on Discord: details, timestamps, images, buttons and spoofing."
      />

      <Form {...form}>
        <RpcCompactPreviewStrip onJump={jumpToPreview} />

        <div className="grid items-start gap-6 xl:grid-cols-12">
          <form
            onSubmit={onSubmit}
            className="min-w-0 space-y-5 xl:col-span-7"
            aria-label="Rich Presence configuration"
          >
            <RpcFormFields />
            <RpcTimeFields />
            <RpcAssets />
            <RpcButtonFields />
            <RpcSpoofFields />

            {(isDirty || saveMutation.isPending) && (
              <div
                role="region"
                aria-label="Unsaved changes"
                className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-[4px] border border-border bg-card px-4 py-3 text-foreground shadow-lg xl:hidden"
              >
                <div className="flex flex-wrap items-center gap-2.5">
                  <StatusPill tone="idle" label="Unsaved changes" />
                  <p className="text-xs font-medium text-muted-foreground">
                    Press{' '}
                    <kbd className="rounded-[3px] border border-border bg-secondary px-1.5 py-0.5 font-mono text-xs font-medium text-foreground">
                      {SAVE_SHORTCUT_LABEL}
                    </kbd>{' '}
                    to save and apply immediately.
                  </p>
                </div>
                <div className="flex items-center gap-2">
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
                  <Button
                    type="submit"
                    size="sm"
                    disabled={saveMutation.isPending}
                  >
                    {saveMutation.isPending ? (
                      <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
                    ) : (
                      <SaveIcon aria-hidden="true" />
                    )}
                    Save changes
                  </Button>
                </div>
              </div>
            )}
          </form>

          <aside
            ref={previewDeckRef}
            id="rpc-preview-deck"
            className="min-w-0 space-y-5 xl:sticky xl:top-20 xl:col-span-5"
          >
            <RpcPreview />
            <RpcQuickActionsCard
              isDirty={isDirty}
              isPending={saveMutation.isPending}
              onSave={() => void onSubmit()}
              onDiscard={() => form.reset()}
            />
            <RpcPresets />
          </aside>
        </div>
      </Form>
      <UnsavedChangesDialog prompt={unsavedPrompt} />
    </div>
  )
}
