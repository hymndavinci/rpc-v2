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

interface AddMonitorDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

export function AddMonitorDialog({ open, onOpenChange }: AddMonitorDialogProps) {
  const addMonitor = useAddMonitor()
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  const [intervalText, setIntervalText] = useState(String(DEFAULT_INTERVAL))

  const handleOpenChange = (next: boolean) => {
    onOpenChange(next)
    if (!next) {
      setName('')
      setUrl('')
      setIntervalText(String(DEFAULT_INTERVAL))
    }
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const parsedInterval = Number.parseInt(intervalText, 10)
    addMonitor.mutate(
      { name: name.trim(), url: url.trim(), interval: parsedInterval || DEFAULT_INTERVAL },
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
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="space-y-1">
            <Label htmlFor="monitor-name">Name</Label>
            <Input
              id="monitor-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              required
              maxLength={60}
              placeholder="Docs site"
              autoComplete="off"
              autoFocus
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="monitor-url">URL</Label>
            <Input
              id="monitor-url"
              type="url"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              required
              placeholder="https://example.com/health"
              autoComplete="off"
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="monitor-interval">Interval (seconds)</Label>
            <Input
              id="monitor-interval"
              type="number"
              min={30}
              max={3600}
              step={1}
              value={intervalText}
              onChange={(event) => setIntervalText(event.target.value)}
            />
            <p className="text-xs text-muted-foreground">Between 30 and 3600 seconds.</p>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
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
