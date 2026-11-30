import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { BrushIcon } from 'lucide-react'
import { toast } from '@heroui/react'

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
import { cleanupWorkerOutputs } from '@/api/ops'
import { friendlyErrorMessage } from '@/lib/errors'

export function CleanupButton() {
  const queryClient = useQueryClient()
  const [confirmOpen, setConfirmOpen] = useState(false)

  const mutation = useMutation({
    mutationFn: cleanupWorkerOutputs,
    onSuccess: (result) => {
      toast.success(`Cleaned ${result?.removed ?? 0} file(s) (${result?.bytesHuman ?? '0 B'})`)
      queryClient.invalidateQueries({ queryKey: ['ops', 'status'] })
      queryClient.invalidateQueries({ queryKey: ['sysinfo'] })
      setConfirmOpen(false)
    },
    onError: (error: Error) => toast.danger(friendlyErrorMessage(error, 'Could not clean up worker outputs.')),
  })

  return (
    <>
      <Button
        variant="outline"
        size="sm"
        onClick={() => setConfirmOpen(true)}
        disabled={mutation.isPending}
      >
        <BrushIcon aria-hidden="true" data-icon="inline-start" />
        Clean outputs
      </Button>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Clean worker outputs?</AlertDialogTitle>
            <AlertDialogDescription>
              This purges expired and orphaned temporary files from the worker output
              directory. Recent files within the retention window are kept.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={mutation.isPending}
              onClick={(event) => {
                event.preventDefault()
                mutation.mutate()
              }}
            >
              {mutation.isPending ? 'Cleaning…' : 'Clean outputs'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
