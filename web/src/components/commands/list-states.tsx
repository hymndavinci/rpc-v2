import type { LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { PackageOpenIcon, RefreshCwIcon, TriangleAlertIcon } from 'lucide-react'

import { getErrorMessage } from '@/api/commands'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'

export function TableSkeleton({ rows = 3, label = 'Loading list' }: { rows?: number; label?: string }) {
  return (
    <div aria-busy="true" aria-label={label} className="space-y-2">
      {Array.from({ length: rows }, (_, index) => (
        <Skeleton key={index} className="h-8 w-full" />
      ))}
    </div>
  )
}

interface EmptyStateProps {
  icon?: LucideIcon
  title: string
  description?: string
  action?: ReactNode
}

export function EmptyState({ icon: Icon = PackageOpenIcon, title, description, action }: EmptyStateProps) {
  return (
    <div
      role="status"
      className="flex flex-col items-center justify-center rounded-lg border border-dashed px-4 py-8 text-center"
    >
      <div
        aria-hidden="true"
        className="mb-3 flex size-9 items-center justify-center rounded-lg bg-default text-muted-foreground"
      >
        <Icon className="size-4" />
      </div>
      <h3 className="text-sm font-medium">{title}</h3>
      {description && (
        <p className="mt-1 max-w-xs text-[13px] leading-relaxed text-muted-foreground">{description}</p>
      )}
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

interface ErrorStateProps {
  error?: unknown
  onRetry?: () => void
}

export function ErrorState({ error, onRetry }: ErrorStateProps) {
  return (
    <Alert variant="destructive" role="alert">
      <TriangleAlertIcon aria-hidden="true" />
      <AlertTitle>Something went wrong</AlertTitle>
      <AlertDescription className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <span className="min-w-0 break-words">{getErrorMessage(error, 'Failed to load data.')}</span>
        {onRetry && (
          <Button variant="outline" size="sm" onClick={onRetry} className="ml-auto">
            <RefreshCwIcon aria-hidden="true" />
            Retry
          </Button>
        )}
      </AlertDescription>
    </Alert>
  )
}

interface ListStatesProps {
  isLoading?: boolean
  error?: unknown
  onRetry?: () => void
  isEmpty: boolean
  emptyTitle: string
  emptyDescription?: string
  emptyAction?: ReactNode
  skeletonRows?: number
  children: ReactNode
}

/**
 * Shared loading / error / empty wrapper for manager lists so every page
 * handles the three states the same way.
 */
export function ListStates({
  isLoading,
  error,
  onRetry,
  isEmpty,
  emptyTitle,
  emptyDescription,
  emptyAction,
  skeletonRows = 3,
  children,
}: ListStatesProps) {
  if (isLoading) return <TableSkeleton rows={skeletonRows} />
  if (error) return <ErrorState error={error} onRetry={onRetry} />
  if (isEmpty) {
    return <EmptyState title={emptyTitle} description={emptyDescription} action={emptyAction} />
  }
  return <>{children}</>
}
