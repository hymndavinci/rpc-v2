import { useEffect, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { RotateCwIcon, SearchIcon, Trash2Icon, XIcon } from 'lucide-react'
import { toast } from '@heroui/react'

import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Input } from '@/components/ui/input'
import { Button } from '@/components/ui/button'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { clearWorkerJobs, type WorkerJobFilters } from '@/api/worker'
import { friendlyErrorMessage } from '@/lib/errors'

const STATUS_OPTIONS = [
  { value: 'ALL', label: 'All statuses' },
  { value: 'queued', label: 'Queued' },
  { value: 'processing', label: 'Processing' },
  { value: 'done', label: 'Done' },
  { value: 'failed', label: 'Failed' },
  { value: 'cancelled', label: 'Cancelled' },
]

interface JobsToolbarProps {
  filters: WorkerJobFilters
  onFiltersChange: (update: (prev: WorkerJobFilters) => WorkerJobFilters) => void
  onResetFilters?: () => void
  availableTypes?: string[]
  totalJobs?: number
}

export function JobsToolbar({
  filters,
  onFiltersChange,
  onResetFilters,
  availableTypes = [],
  totalJobs,
}: JobsToolbarProps) {
  const queryClient = useQueryClient()
  const [typeDraft, setTypeDraft] = useState(filters.type)
  const [prevFilterType, setPrevFilterType] = useState(filters.type)
  const [confirmOpen, setConfirmOpen] = useState(false)

  // Keep input in sync when filters.type is changed via reset or quick chips.
  if (filters.type !== prevFilterType) {
    setPrevFilterType(filters.type)
    setTypeDraft(filters.type)
  }

  // Debounce the free-text type filter so typing does not refetch per keystroke.
  useEffect(() => {
    const trimmed = typeDraft.trim()
    const timer = window.setTimeout(() => {
      onFiltersChange((prev) =>
        prev.type === trimmed ? prev : { ...prev, type: trimmed },
      )
    }, 400)
    return () => window.clearTimeout(timer)
  }, [typeDraft, onFiltersChange])

  const clearMutation = useMutation({
    mutationFn: clearWorkerJobs,
    onSuccess: (result) => {
      toast.success(`Cleared ${result?.deleted ?? 0} finished job(s)`)
      queryClient.invalidateQueries({ queryKey: ['worker', 'jobs'] })
      setConfirmOpen(false)
    },
    onError: (error: Error) => toast.danger(friendlyErrorMessage(error, 'Could not clear jobs.')),
  })

  const hasFilters = filters.status !== '' || filters.type !== '' || typeDraft.trim() !== ''
  const clearDisabled = clearMutation.isPending || totalJobs === 0

  function handleReset() {
    setTypeDraft('')
    if (onResetFilters) {
      onResetFilters()
    } else {
      onFiltersChange(() => ({ status: '', type: '' }))
    }
  }

  function handleSelectTypeChip(type: string) {
    const nextType = filters.type === type ? '' : type
    setTypeDraft(nextType)
    onFiltersChange((prev) => ({ ...prev, type: nextType }))
  }

  return (
    <div className="flex flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={filters.status || 'ALL'}
            onValueChange={(value) =>
              onFiltersChange((prev) => ({ ...prev, status: value === 'ALL' ? '' : value }))
            }
          >
            <SelectTrigger aria-label="Filter jobs by status" className="h-8 w-[140px]">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {STATUS_OPTIONS.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="relative">
            <SearchIcon
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              type="text"
              value={typeDraft}
              onChange={(event) => setTypeDraft(event.target.value)}
              placeholder="Filter by type…"
              aria-label="Filter jobs by type"
              className="h-8 w-40 pl-8 sm:w-48"
            />
          </div>

          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            aria-label="Refresh jobs"
            onClick={() => queryClient.invalidateQueries({ queryKey: ['worker', 'jobs'] })}
          >
            <RotateCwIcon aria-hidden="true" />
          </Button>

          {hasFilters && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={handleReset}
            >
              <XIcon aria-hidden="true" data-icon="inline-start" />
              Reset filters
            </Button>
          )}
        </div>

        <Button
          type="button"
          variant="destructive"
          size="sm"
          onClick={() => setConfirmOpen(true)}
          disabled={clearDisabled}
        >
          <Trash2Icon aria-hidden="true" data-icon="inline-start" />
          Clear all
        </Button>
      </div>

      {availableTypes.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Quick type filters">
          <span className="text-xs font-medium text-muted-foreground">
            Types:
          </span>
          {availableTypes.map((type) => {
            const active = filters.type === type
            return (
              <Button
                key={type}
                type="button"
                variant={active ? 'default' : 'outline'}
                size="xs"
                aria-pressed={active}
                className="capitalize"
                onClick={() => handleSelectTypeChip(type)}
              >
                {type}
              </Button>
            )
          })}
        </div>
      )}

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clear finished jobs?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes all completed, failed, and cancelled job records along with
              their output files. Queued and currently running jobs are kept.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep jobs</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={clearMutation.isPending}
              onClick={(event) => {
                event.preventDefault()
                clearMutation.mutate()
              }}
            >
              {clearMutation.isPending ? 'Clearing…' : 'Clear finished'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
