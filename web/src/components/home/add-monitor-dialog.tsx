import { useState, type FormEvent } from 'react'
import { LoaderCircleIcon } from 'lucide-react'
import { toast } from '@heroui/react'

import { useAddMonitor } from '@/api/home'
import { ApiError } from '@/api/client'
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

const DEFAULT_INTERVAL = 60
const MIN_INTERVAL = 10
const MAX_INTERVAL = 86400

interface FieldErrors {
  name?: string
  url?: string
  interval?: string
}

interface AddMonitorDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

function isValidHttpUrl(raw: string): boolean {
  if (!/^https?:\/\//i.test(raw)) return false
  try {
    const parsed = new URL(raw)
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

export function AddMonitorDialog({ open, onOpenChange }: AddMonitorDialogProps) {
  const addMonitor = useAddMonitor()
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [intervalText, setIntervalText] = useState(String(DEFAULT_INTERVAL))
  const [errors, setErrors] = useState<FieldErrors>({})

  const handleOpenChange = (next: boolean) => {
    onOpenChange(next)
    if (!next) {
      setName('')
      setUrl('')
      setIntervalText(String(DEFAULT_INTERVAL))
      setErrors({})
    }
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (addMonitor.isPending) return

    const trimmedName = name.trim()
    const trimmedUrl = url.trim()
    const trimmedInterval = intervalText.trim()
    const nextErrors: FieldErrors = {}

    if (!trimmedName) {
      nextErrors.name = 'Name is required.'
    }

    if (!isValidHttpUrl(trimmedUrl)) {
      nextErrors.url = 'URL must start with http:// or https://'
    }

    const intervalIsInteger = /^\d+$/.test(trimmedInterval)
    const parsedInterval = intervalIsInteger ? Number.parseInt(trimmedInterval, 10) : Number.NaN
    if (
      !intervalIsInteger ||
      !Number.isFinite(parsedInterval) ||
      parsedInterval < MIN_INTERVAL ||
      parsedInterval > MAX_INTERVAL
    ) {
      nextErrors.interval = `Interval must be a number between ${MIN_INTERVAL} and ${MAX_INTERVAL} seconds`
    }

    if (Object.keys(nextErrors).length > 0) {
      setErrors(nextErrors)
      return
    }

    setErrors({})
    addMonitor.mutate(
      { name: trimmedName, url: trimmedUrl, interval: parsedInterval },
      {
        onSuccess: () => {
          toast.success('Monitor added')
          handleOpenChange(false)
        },
        onError: (cause) =>
          toast.danger(
            cause instanceof ApiError ? cause.message : 'Could not add the monitor',
          ),
      },
    )
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Add uptime monitor</DialogTitle>
          <DialogDescription>
            Check an HTTP endpoint on a fixed schedule.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={handleSubmit} noValidate className="space-y-3">
          <fieldset disabled={addMonitor.isPending} className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="monitor-name">Name</Label>
            <Input
              id="monitor-name"
              value={name}
              onChange={(event) => {
                setName(event.target.value)
                if (errors.name) setErrors((prev) => ({ ...prev, name: undefined }))
              }}
              aria-invalid={Boolean(errors.name)}
              aria-describedby={errors.name ? 'monitor-name-error' : undefined}
              maxLength={60}
              placeholder="Docs site"
              autoComplete="off"
              autoFocus
            />
            {errors.name && (
              <p id="monitor-name-error" role="alert" className="text-xs text-destructive">
                {errors.name}
              </p>
            )}
          </div>
          <div className="space-y-1">
            <Label htmlFor="monitor-url">URL</Label>
            <Input
              id="monitor-url"
              type="url"
              value={url}
              onChange={(event) => {
                setUrl(event.target.value)
                if (errors.url) setErrors((prev) => ({ ...prev, url: undefined }))
              }}
              aria-invalid={Boolean(errors.url)}
              aria-describedby={errors.url ? 'monitor-url-error' : undefined}
              placeholder="https://example.com/health"
              autoComplete="off"
            />
            {errors.url && (
              <p id="monitor-url-error" role="alert" className="text-xs text-destructive">
                {errors.url}
              </p>
            )}
          </div>
          <div className="space-y-1">
            <Label htmlFor="monitor-interval">Interval (seconds)</Label>
            <Input
              id="monitor-interval"
              type="number"
              min={MIN_INTERVAL}
              max={MAX_INTERVAL}
              step={1}
              value={intervalText}
              onChange={(event) => {
                setIntervalText(event.target.value)
                if (errors.interval) setErrors((prev) => ({ ...prev, interval: undefined }))
              }}
              aria-invalid={Boolean(errors.interval)}
              aria-describedby={
                errors.interval ? 'monitor-interval-error' : 'monitor-interval-hint'
              }
            />
            {errors.interval ? (
              <p id="monitor-interval-error" role="alert" className="text-xs text-destructive">
                {errors.interval}
              </p>
            ) : (
              <p id="monitor-interval-hint" className="text-xs text-muted-foreground">
                Between {MIN_INTERVAL} and {MAX_INTERVAL} seconds.
              </p>
            )}
          </div>
          </fieldset>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={addMonitor.isPending}
              onClick={() => handleOpenChange(false)}
            >
              Cancel
            </Button>
            <Button type="submit" disabled={addMonitor.isPending}>
              {addMonitor.isPending && (
                <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
              )}
              Add monitor
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
