import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from '@heroui/react'
import { useFormContext } from 'react-hook-form'

import { getErrorMessage } from '@/api/commands'
import {
  deleteRpcImage,
  fetchRpcImages,
  RPC_IMAGE_ACCEPTED_TYPES,
  RPC_IMAGE_MAX_BYTES,
  RPC_IMAGES_QUERY_KEY,
  uploadRpcImage,
  type UploadedImage,
} from '@/api/rpc'
import { ConfirmDeleteButton } from '@/components/commands/confirm-delete-button'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'

import { RpcAssetSlot } from './rpc-asset-slot'
import { type RpcFormValues } from './rpc-types'

type UploadSlot = 'large' | 'small'

function extractUploadFilename(url: string): string | null {
  const match = url.match(/\/uploads\/rpc\/([^/?#\s]+)/i)
  return match ? (match[1] ?? null) : null
}

/** Image assets: large/small URLs with per-slot uploads plus a gallery of uploaded files. */
export function RpcAssets() {
  const queryClient = useQueryClient()
  const { setValue, watch } = useFormContext<RpcFormValues>()
  const [upload, setUpload] = useState<{ slot: UploadSlot; percent: number } | null>(null)
  const [sessionImages, setSessionImages] = useState<UploadedImage[]>([])

  const imagesQuery = useQuery({
    queryKey: RPC_IMAGES_QUERY_KEY,
    queryFn: fetchRpcImages,
  })

  const uploadMutation = useMutation({
    mutationFn: ({ file, slot }: { file: File; slot: UploadSlot }) =>
      uploadRpcImage(file, (percent) => setUpload({ slot, percent })),
    onSuccess: (result, variables) => {
      const targetField = variables.slot === 'large' ? 'largeImage' : 'smallImage'
      setValue(targetField, result.url, { shouldDirty: true })
      if (result.filename) {
        setSessionImages((prev) => [
          result,
          ...prev.filter((item) => item.filename !== result.filename),
        ])
      }
      void queryClient.invalidateQueries({ queryKey: RPC_IMAGES_QUERY_KEY })
      toast.success('Image uploaded')
    },
    onError: (error) => toast.danger(getErrorMessage(error, 'Image upload failed.')),
    onSettled: () => setUpload(null),
  })

  const deleteMutation = useMutation({
    mutationFn: deleteRpcImage,
    onSuccess: (_data, filename) => {
      for (const slot of ['largeImage', 'smallImage'] as const) {
        if (extractUploadFilename(watch(slot)) === filename) {
          setValue(slot, '', { shouldDirty: true })
        }
      }
      setSessionImages((prev) => prev.filter((item) => item.filename !== filename))
      void queryClient.invalidateQueries({ queryKey: RPC_IMAGES_QUERY_KEY })
      toast.success('Image deleted')
    },
    onError: (error) => toast.danger(getErrorMessage(error, 'Could not delete the image.')),
  })

  const largeUrl = watch('largeImage') ?? ''
  const smallUrl = watch('smallImage') ?? ''
  const largeName = extractUploadFilename(largeUrl)
  const smallName = extractUploadFilename(smallUrl)

  const gallery = useMemo<UploadedImage[]>(() => {
    const byFilename = new Map<string, UploadedImage>()
    for (const item of imagesQuery.data ?? []) {
      byFilename.set(item.filename, item)
    }
    for (const item of sessionImages) {
      if (!byFilename.has(item.filename)) byFilename.set(item.filename, item)
    }
    if (largeName && !byFilename.has(largeName)) {
      byFilename.set(largeName, { filename: largeName, url: largeUrl })
    }
    if (smallName && !byFilename.has(smallName)) {
      byFilename.set(smallName, { filename: smallName, url: smallUrl })
    }
    return [...byFilename.values()]
  }, [imagesQuery.data, sessionImages, largeName, largeUrl, smallName, smallUrl])

  const handleFileSelected = (slot: UploadSlot, file: File) => {
    if (!RPC_IMAGE_ACCEPTED_TYPES.includes(file.type)) {
      toast.danger('Unsupported file. Use JPG, PNG, GIF or WebP.')
      return
    }
    if (file.size > RPC_IMAGE_MAX_BYTES) {
      toast.danger('File is larger than the 8 MB limit.')
      return
    }
    setUpload({ slot, percent: 0 })
    uploadMutation.mutate({ file, slot })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Images</CardTitle>
        <CardDescription>
          External URLs or uploads (JPG, PNG, GIF, WebP up to 8 MB). Game spoofing ignores these.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 lg:grid-cols-2">
          <RpcAssetSlot
            title="Large image"
            urlField="largeImage"
            textField="largeText"
            uploading={upload?.slot === 'large'}
            progress={upload?.slot === 'large' ? upload.percent : 0}
            onFileSelected={(file) => handleFileSelected('large', file)}
          />
          <RpcAssetSlot
            title="Small image"
            urlField="smallImage"
            textField="smallText"
            uploading={upload?.slot === 'small'}
            progress={upload?.slot === 'small' ? upload.percent : 0}
            onFileSelected={(file) => handleFileSelected('small', file)}
          />
        </div>

        <div>
          <p className="text-sm font-medium">Uploaded gallery</p>
          {gallery.length === 0 ? (
            <p className="mt-1 text-xs text-muted-foreground">
              No uploaded images yet. Upload, drop, or paste a file above to add one.
            </p>
          ) : (
            <ul className="mt-2 space-y-2" role="list" aria-label="Uploaded images">
              {gallery.map((entry) => {
                const isLarge = largeName === entry.filename
                const isSmall = smallName === entry.filename
                return (
                  <li key={entry.filename} className="flex flex-wrap items-center gap-3 rounded-lg border p-2">
                    <img
                      src={entry.url}
                      alt=""
                      aria-hidden="true"
                      loading="lazy"
                      className="size-12 shrink-0 rounded-md border object-cover"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <span className="block truncate font-mono text-xs">{entry.filename}</span>
                      {(isLarge || isSmall) && (
                        <div className="flex flex-wrap gap-1">
                          {isLarge && <Badge variant="secondary">Large</Badge>}
                          {isSmall && <Badge variant="secondary">Small</Badge>}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button
                        type="button"
                        variant={isLarge ? 'secondary' : 'outline'}
                        size="xs"
                        disabled={isLarge}
                        onClick={() => setValue('largeImage', entry.url, { shouldDirty: true })}
                      >
                        Set Large
                      </Button>
                      <Button
                        type="button"
                        variant={isSmall ? 'secondary' : 'outline'}
                        size="xs"
                        disabled={isSmall}
                        onClick={() => setValue('smallImage', entry.url, { shouldDirty: true })}
                      >
                        Set Small
                      </Button>
                      <ConfirmDeleteButton
                        itemLabel={`"${entry.filename}"`}
                        description="Removes the file from the server and clears it from this form."
                        pending={deleteMutation.isPending}
                        onConfirm={() => deleteMutation.mutate(entry.filename)}
                      />
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
