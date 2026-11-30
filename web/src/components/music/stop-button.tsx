import { LoaderCircleIcon, SquareIcon } from 'lucide-react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'

interface StopButtonProps {
  connected: boolean
  pending: boolean
  onStop: () => void
}

/** Destructive transport control: stops playback and disconnects after confirm. */
export function StopButton({ connected, pending, onStop }: StopButtonProps) {
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          variant="destructive"
          className="ml-auto"
          disabled={!connected || pending}
          aria-label="Stop playback and disconnect"
        >
          {pending ? (
            <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
          ) : (
            <SquareIcon aria-hidden="true" />
          )}
          Stop
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Stop playback?</AlertDialogTitle>
          <AlertDialogDescription>
            This clears the queue, stops the current track and disconnects the bot from voice.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancel</AlertDialogCancel>
          <AlertDialogAction variant="destructive" onClick={onStop}>
            Stop playback
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
