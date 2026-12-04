import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { LoaderCircleIcon } from 'lucide-react'
import { useFormContext } from 'react-hook-form'
import { toast } from '@heroui/react'

import { addRpcPreset, RPC_PRESETS_QUERY_KEY } from '@/api/rpc'
import { getErrorMessage } from '@/lib/errors'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { FormItem } from '@/components/ui/form'
import { Label } from '@/components/ui/label'
import { Input } from '@/components/ui/input'

import type { RpcFormValues } from './rpc-types'

interface RpcPresetDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '')
    .slice(0, 32)
}

/** "Save current as preset" dialog, prefilled from the live form values. */
export function RpcPresetDialog({ open, onOpenChange }: RpcPresetDialogProps) {
  const { getValues } = useFormContext<RpcFormValues>()
  const queryClient = useQueryClient()

  const [key, setKey] = useState('')
  const [name, setName] = useState('')
  const [applicationId, setApplicationId] = useState('')
  const [image, setImage] = useState('')

  const [prevOpen, setPrevOpen] = useState(false)

  const prefill = () => {
    const values = getValues()
    setName(values.name)
    setKey(slugify(values.name))
    setApplicationId(values.applicationId)
    setImage(values.largeImage)
  }

  if (open !== prevOpen) {
    setPrevOpen(open)
    if (open) prefill()
  }

  const handleOpenChange = (nextOpen: boolean) => {
    if (nextOpen) prefill()
    onOpenChange(nextOpen)
  }

  const saveMutation = useMutation({
    mutationFn: () => addRpcPreset({ key: slugify(key), name, applicationId, image }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: RPC_PRESETS_QUERY_KEY })
      toast.success('Preset saved')
      onOpenChange(false)
    },
    onError: (error) => toast.danger(getErrorMessage(error, 'Could not save the preset.')),
  })

  const canSave = slugify(key) !== '' && name.trim() !== '' && applicationId.trim() !== ''

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Save current as preset</DialogTitle>
          <DialogDescription>
            Stores name, application ID and large image so they can be reapplied later.
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault()
            if (canSave) saveMutation.mutate()
          }}
        >
          <FormItem>
            <Label htmlFor="rpc-preset-key" className="text-[13px] font-semibold">
              Key
            </Label>
            <Input
              id="rpc-preset-key"
              value={key}
              onChange={(event) => setKey(event.target.value)}
              placeholder="lowercase-key"
              aria-describedby="rpc-preset-key-hint"
              className="font-mono text-xs"
              required
            />
            <p id="rpc-preset-key-hint" className="text-xs text-muted-foreground">
              Lowercase letters, numbers, dashes and underscores only.
            </p>
          </FormItem>
          <FormItem>
            <Label htmlFor="rpc-preset-name" className="text-[13px] font-semibold">
              Name
            </Label>
            <Input id="rpc-preset-name" value={name} onChange={(event) => setName(event.target.value)} required />
          </FormItem>
          <FormItem>
            <Label htmlFor="rpc-preset-app-id" className="text-[13px] font-semibold">
              Application ID
            </Label>
            <Input
              id="rpc-preset-app-id"
              value={applicationId}
              onChange={(event) => setApplicationId(event.target.value)}
              inputMode="numeric"
              className="font-mono text-xs"
              required
            />
          </FormItem>
          <FormItem>
            <Label htmlFor="rpc-preset-image" className="text-[13px] font-semibold">
              Large image URL (optional)
            </Label>
            <Input
              id="rpc-preset-image"
              value={image}
              onChange={(event) => setImage(event.target.value)}
              type="url"
              placeholder="https://…"
              className="font-mono text-xs"
            />
          </FormItem>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!canSave || saveMutation.isPending}>
              {saveMutation.isPending && <LoaderCircleIcon aria-hidden="true" className="animate-spin" />}
              Save preset
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

