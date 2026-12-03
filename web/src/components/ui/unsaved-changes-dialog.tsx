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
import type { UnsavedChangesPrompt } from '@/hooks/use-unsaved-changes'

interface UnsavedChangesDialogProps {
  prompt: UnsavedChangesPrompt
  title?: string
  description?: string
}

export function UnsavedChangesDialog({
  prompt,
  title = 'Unsaved changes',
  description = 'You have unsaved changes. Leave this page anyway and discard them?',
}: UnsavedChangesDialogProps) {
  return (
    <AlertDialog
      open={prompt.open}
      onOpenChange={(open) => {
        if (!open) prompt.stay()
      }}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel onClick={prompt.stay}>Stay</AlertDialogCancel>
          <AlertDialogAction
            variant="destructive"
            onClick={(event) => {
              event.preventDefault()
              prompt.proceed()
            }}
          >
            Leave page
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}
