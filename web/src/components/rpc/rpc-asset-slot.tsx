import { useRef, useState, type ClipboardEvent, type DragEvent } from 'react'
import { ImageIcon, TriangleAlertIcon, UploadIcon, XIcon } from 'lucide-react'
import { useFormContext } from 'react-hook-form'

import { Button } from '@/components/ui/button'
import { FormControl, FormDescription, FormField, FormItem, FormLabel } from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Progress } from '@/components/ui/progress'
import { cn } from '@/lib/utils'

import { DIRECT_IMAGE_HINT, EXTERNAL_URL_HINT, isHttpUrl, isPinterestPageUrl } from './rpc-image-url'
import type { RpcFormValues } from './rpc-types'

export type RpcAssetSlotField = 'largeImage' | 'smallImage'

interface RpcAssetSlotProps {
  title: string
  urlField: RpcAssetSlotField
  textField: 'largeText' | 'smallText'
  uploading: boolean
  progress: number
  onFileSelected: (file: File) => void
}

const ACCEPTED = 'image/jpeg,image/png,image/gif,image/webp'

/** One image slot: inline thumbnail, URL input with clear, tooltip text, drag-and-drop & paste upload. */
export function RpcAssetSlot({
  title,
  urlField,
  textField,
  uploading,
  progress,
  onFileSelected,
}: RpcAssetSlotProps) {
  const { control, setValue, watch } = useFormContext<RpcFormValues>()
  const inputRef = useRef<HTMLInputElement>(null)
  const [dragging, setDragging] = useState(false)
  const [failedUrl, setFailedUrl] = useState<string | null>(null)

  const urlValue = watch(urlField) ?? ''
  const hasUrl = urlValue.trim() !== ''
  const thumbFailed = failedUrl === urlValue

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    if (!uploading) setDragging(true)
  }

  const handleDragLeave = (event: DragEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
      setDragging(false)
    }
  }

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault()
    setDragging(false)
    if (uploading) return
    const file = event.dataTransfer.files?.[0]
    if (file) onFileSelected(file)
  }

  const handlePaste = (event: ClipboardEvent<HTMLDivElement>) => {
    if (uploading) return
    const items = event.clipboardData?.items
    if (!items) return
    for (const item of items) {
      if (item.type.startsWith('image/')) {
        const file = item.getAsFile()
        if (file) {
          event.preventDefault()
          onFileSelected(file)
          return
        }
      }
    }
  }

  return (
    <div
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      onPaste={handlePaste}
      className={cn(
        'space-y-3 rounded-[4px] border border-dashed p-3.5 transition-colors',
        dragging
          ? 'border-ring bg-accent/5'
          : 'border-border bg-secondary/35',
      )}
    >
      <div className="flex items-center gap-3">
        <div className="flex size-12 shrink-0 items-center justify-center overflow-hidden rounded-[3px] border border-separator bg-card">
          {isHttpUrl(urlValue) && !thumbFailed ? (
            <img
              src={urlValue}
              alt=""
              aria-hidden="true"
              loading="lazy"
              referrerPolicy="no-referrer"
              onError={() => setFailedUrl(urlValue)}
              className="size-full object-cover"
            />
          ) : isHttpUrl(urlValue) && thumbFailed ? (
            <TriangleAlertIcon aria-hidden="true" className="size-4 text-warning-text" />
          ) : (
            <ImageIcon aria-hidden="true" className="size-4 text-muted-foreground" />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-heading text-sm font-semibold tracking-tight">{title}</p>
          <p className="truncate text-xs text-muted-foreground">
            {dragging ? 'Drop image to upload…' : 'Drop or paste image here'}
          </p>
        </div>
        {hasUrl && (
          <Button
            type="button"
            variant="outline"
            size="icon-xs"
            disabled={uploading}
            aria-label={`Clear ${title.toLowerCase()}`}
            title={`Clear ${title.toLowerCase()}`}
            onClick={() => setValue(urlField, '', { shouldDirty: true })}
          >
            <XIcon aria-hidden="true" className="size-3.5" />
          </Button>
        )}
      </div>

      <FormField
        control={control}
        name={urlField}
        render={({ field }) => (
          <FormItem>
            <FormLabel className="text-[13px] font-semibold">{title} URL</FormLabel>
            <FormControl>
              <Input
                type="url"
                placeholder="https://…"
                className="font-mono text-xs"
                {...field}
                value={field.value ?? ''}
              />
            </FormControl>
            <FormDescription>{EXTERNAL_URL_HINT}</FormDescription>
            {isPinterestPageUrl(field.value) && (
              <p className="rounded-[3px] border border-warning/40 bg-warning/10 px-2.5 py-1.5 text-xs font-medium text-foreground">
                Pinterest page link detected. {DIRECT_IMAGE_HINT}
              </p>
            )}
          </FormItem>
        )}
      />

      <FormField
        control={control}
        name={textField}
        render={({ field }) => (
          <FormItem>
            <FormLabel className="text-[13px] font-semibold">{title} tooltip</FormLabel>
            <FormControl>
              <Input placeholder="Shown on hover" {...field} value={field.value ?? ''} />
            </FormControl>
          </FormItem>
        )}
      />

      <input
        ref={inputRef}
        type="file"
        accept={ACCEPTED}
        className="hidden"
        aria-label={`Upload ${title.toLowerCase()} image`}
        onChange={(event) => {
          const file = event.target.files?.[0]
          if (file) onFileSelected(file)
          event.target.value = ''
        }}
      />
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
        >
          <UploadIcon aria-hidden="true" />
          {uploading ? `Uploading ${progress}%…` : 'Upload…'}
        </Button>
      </div>

      {uploading && <Progress value={progress} aria-label={`Uploading ${title.toLowerCase()}`} />}
    </div>
  )
}
