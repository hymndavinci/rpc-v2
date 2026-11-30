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

export interface PendingJobAction {
  kind: 'cancel' | 'delete'
  jobId: string
}

interface JobConfirmDialogProps {
  action: PendingJobAction | null
  busy: boolean
  onConfirm: () => void
  onOpenChange: (open: boolean) => void
}

export function JobConfirmDialog({ action, busy, onConfirm, onOpenChange }: JobConfirmDialogProps) {
  const isDelete = action?.kind === 'delete'
  const verb = isDelete ? 'Delete' : 'Cancel'

  return (
    <AlertDialog open={action !== null} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {verb} job {action?.jobId ?? ''}?
          </AlertDialogTitle>
          <AlertDialogDescription>
            {isDelete
              ? 'This permanently removes the job record and any files it produced.'
              : 'The queued or running job will be stopped.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Dismiss</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            disabled={busy}
            onClick={(event) => {
              event.preventDefault()
              onConfirm()
            }}
          >
            {busy ? 'Working…' : `${verb} job`}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
