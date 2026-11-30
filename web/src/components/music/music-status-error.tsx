import { RefreshCwIcon, TriangleAlertIcon } from 'lucide-react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'

interface MusicStatusErrorProps {
  message: string
  onRetry: () => void
}

/**
 * Inline failure state for the whole music panel (e.g. Lavalink not configured).
 * Shown instead of the cards so a broken backend never crashes the page.
 */
export function MusicStatusError({ message, onRetry }: MusicStatusErrorProps) {
  return (
    <Alert variant="destructive" role="alert">
      <TriangleAlertIcon aria-hidden="true" />
      <AlertTitle>Music service unavailable</AlertTitle>
      <AlertDescription>
        {message} If this persists, ask an operator to check the Lavalink configuration.
      </AlertDescription>
      <Button variant="outline" size="sm" className="mt-2 justify-self-start" onClick={onRetry}>
        <RefreshCwIcon aria-hidden="true" />
        Retry
      </Button>
    </Alert>
  )
}
