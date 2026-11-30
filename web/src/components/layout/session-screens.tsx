import type { ReactNode } from 'react'
import { LoaderCircleIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

function FullScreen({ children }: { children: ReactNode }) {
  return (
    <div
      className="flex min-h-svh flex-col items-center justify-center gap-4 px-4 text-center"
    >
      {children}
    </div>
  )
}

export function SessionSplash() {
  return (
    <FullScreen aria-busy="true">
      <Skeleton className="size-12 rounded-lg" aria-hidden="true" />
      <p className="text-sm text-muted-foreground">Loading dashboard...</p>
    </FullScreen>
  )
}

export function WaitingScreen({ onRetry }: { onRetry?: () => void }) {
  return (
    <FullScreen>
      <LoaderCircleIcon
        aria-hidden="true"
        className="size-8 animate-spin text-muted-foreground"
      />
      <p role="status" className="text-sm font-medium">
        Waiting for accounts to load...
      </p>
      <p className="max-w-xs text-sm text-muted-foreground">
        This page will open automatically once the worker finishes loading your
        accounts.
      </p>
      {onRetry && (
        <Button variant="outline" size="sm" onClick={onRetry}>
          Check again
        </Button>
      )}
    </FullScreen>
  )
}

export function SessionErrorScreen({ onRetry }: { onRetry: () => void }) {
  return (
    <FullScreen>
      <Card className="w-full max-w-sm">
        <CardContent>
          <h1 className="text-sm font-semibold">Could not load your session</h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            The dashboard failed to reach the API. Check that the backend is
            running and try again.
          </p>
          <Button className="mt-4 w-full" onClick={onRetry}>
            Try again
          </Button>
        </CardContent>
      </Card>
    </FullScreen>
  )
}
