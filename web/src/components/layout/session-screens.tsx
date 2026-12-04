import type { ReactNode } from 'react'
import { AlertTriangleIcon, LoaderCircleIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'

function FullScreen({
  children,
  busy = false,
}: {
  children: ReactNode
  busy?: boolean
}) {
  return (
    <div
      aria-busy={busy || undefined}
      className="flex min-h-svh flex-col items-center justify-center gap-4 bg-background px-4 text-center"
    >
      {children}
    </div>
  )
}

export function SessionSplash() {
  return (
    <FullScreen busy>
      <div className="flex flex-col items-center gap-3 rounded-[4px] border border-border bg-card px-6 py-5 shadow-[0_1px_2px_rgba(17,19,21,0.05)]">
        <Skeleton className="size-8 rounded-[3px]" aria-hidden="true" />
        <p className="text-xs font-medium text-muted-foreground">
          Loading dashboard…
        </p>
      </div>
    </FullScreen>
  )
}

export function WaitingScreen({ onRetry }: { onRetry?: () => void }) {
  return (
    <FullScreen>
      <Card className="w-full max-w-sm">
        <CardContent className="flex flex-col items-center gap-3 p-6">
          <div className="flex size-10 items-center justify-center rounded-[3px] border border-border bg-secondary text-foreground">
            <LoaderCircleIcon aria-hidden="true" className="size-5 animate-spin" />
          </div>
          <p
            role="status"
            className="text-base font-semibold tracking-tight text-foreground"
          >
            Waiting for accounts to load…
          </p>
          <p className="max-w-xs text-xs leading-relaxed text-muted-foreground">
            This page will open automatically once the worker finishes loading your
            accounts.
          </p>
          {onRetry && (
            <Button variant="outline" size="sm" onClick={onRetry} className="mt-1">
              Check again
            </Button>
          )}
        </CardContent>
      </Card>
    </FullScreen>
  )
}

export function SessionErrorScreen({ onRetry }: { onRetry: () => void }) {
  return (
    <FullScreen>
      <Card className="w-full max-w-sm">
        <CardContent className="p-6 text-left">
          <span className="inline-flex items-center gap-1.5 rounded-[3px] border border-destructive/30 bg-destructive/10 px-2 py-0.5 text-xs font-medium text-destructive">
            <AlertTriangleIcon aria-hidden="true" className="size-3.5 shrink-0" />
            Connection error
          </span>
          <h1 className="mt-3 text-base font-semibold tracking-tight text-foreground">
            Could not load your session
          </h1>
          <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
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
