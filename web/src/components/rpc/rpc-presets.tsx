import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { PlusIcon } from 'lucide-react'
import { useFormContext } from 'react-hook-form'
import { toast } from '@heroui/react'

import { deleteRpcPreset, fetchRpcPresets, RPC_PRESETS_QUERY_KEY } from '@/api/rpc'
import { getErrorMessage } from '@/lib/errors'
import { ConfirmDeleteButton } from '@/components/commands/confirm-delete-button'
import { ListStates } from '@/components/commands/list-states'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'

import { RpcPresetDialog } from './rpc-preset-dialog'
import type { RpcFormValues } from './rpc-types'

/** Preset manager: list saved presets, apply them to the form or delete them. */
export function RpcPresets() {
  const { setValue } = useFormContext<RpcFormValues>()
  const queryClient = useQueryClient()
  const query = useQuery({ queryKey: RPC_PRESETS_QUERY_KEY, queryFn: fetchRpcPresets })
  const [dialogOpen, setDialogOpen] = useState(false)

  const deleteMutation = useMutation({
    mutationFn: deleteRpcPreset,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: RPC_PRESETS_QUERY_KEY })
      toast.success('Preset deleted')
    },
    onError: (error) => toast.danger(getErrorMessage(error, 'Could not delete the preset.')),
  })

  const applyPreset = (key: string) => {
    const preset = query.data?.find((item) => item.key === key)
    if (!preset) return
    setValue('name', preset.name, { shouldDirty: true })
    setValue('applicationId', preset.applicationId, { shouldDirty: true })
    if (preset.image !== '') {
      setValue('largeImage', preset.image, { shouldDirty: true })
    }
    toast.info(`Applied preset "${preset.name}"`)
  }

  return (
    <Card className="gap-0 overflow-hidden p-0">
      <CardHeader className="border-b border-separator bg-secondary/50 px-4 py-3">
        <div className="space-y-0.5">
          <CardTitle>Presets</CardTitle>
          <CardDescription>Saved name / application ID / image combinations.</CardDescription>
        </div>
        <CardAction>
          <Button variant="outline" size="sm" onClick={() => setDialogOpen(true)}>
            <PlusIcon aria-hidden="true" />
            Save current
          </Button>
        </CardAction>
      </CardHeader>
      <CardContent className="p-4">
        <ListStates
          isLoading={query.isPending}
          error={query.isError ? query.error : undefined}
          onRetry={() => void query.refetch()}
          isEmpty={(query.data ?? []).length === 0}
          emptyTitle="No presets yet"
          emptyDescription="Save the current presence as a preset to reuse it later."
          skeletonRows={2}
        >
          <ul className="space-y-2" role="list" aria-label="RPC presets">
            {(query.data ?? []).map((preset) => (
              <li
                key={preset.key}
                className="flex flex-col gap-2.5 rounded-[3px] border border-separator bg-card p-3 transition-colors hover:bg-secondary/35 sm:flex-row sm:items-center sm:gap-3"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3">
                  {preset.image === '' ? (
                    <div
                      aria-hidden="true"
                      className="flex size-10 shrink-0 items-center justify-center rounded-[3px] border border-separator bg-secondary font-heading text-sm font-semibold text-foreground"
                    >
                      {preset.name.charAt(0).toUpperCase()}
                    </div>
                  ) : (
                    <img
                      src={preset.image}
                      alt=""
                      aria-hidden="true"
                      loading="lazy"
                      referrerPolicy="no-referrer"
                      className="size-10 shrink-0 rounded-[3px] border border-separator bg-secondary object-cover"
                    />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-heading text-sm font-semibold tracking-tight text-foreground">
                      {preset.name}
                    </p>
                    <p className="truncate font-mono text-xs text-muted-foreground">
                      {preset.applicationId || 'No application ID'}
                    </p>
                  </div>
                </div>
                <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">
                  {preset.image === '' && <Badge variant="secondary">No image</Badge>}
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    aria-label={`Apply preset ${preset.name}`}
                    onClick={() => applyPreset(preset.key)}
                  >
                    Apply
                  </Button>
                  <ConfirmDeleteButton
                    itemLabel={`preset "${preset.name}"`}
                    description="The preset is removed permanently; the current presence is untouched."
                    pending={deleteMutation.isPending}
                    onConfirm={() => deleteMutation.mutate(preset.key)}
                  />
                </div>
              </li>
            ))}
          </ul>
        </ListStates>
      </CardContent>

      <RpcPresetDialog open={dialogOpen} onOpenChange={setDialogOpen} />
    </Card>
  )
}
