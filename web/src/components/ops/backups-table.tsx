import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { DownloadIcon, LoaderCircleIcon, PackageOpenIcon, Trash2Icon } from 'lucide-react'
import { Chip, Table, toast } from '@heroui/react'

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
import { deleteBackup, downloadBackup, type BackupItem } from '@/api/ops'
import { friendlyErrorMessage } from '@/lib/errors'
import { formatDateTime } from '@/lib/format'

export function BackupsTable({ items }: { items: BackupItem[] }) {
  const queryClient = useQueryClient()
  const [pendingName, setPendingName] = useState<string | null>(null)
  const [downloadingName, setDownloadingName] = useState<string | null>(null)

  const mutation = useMutation({
    mutationFn: deleteBackup,
    onSuccess: (_data, name) => {
      toast.success(`Backup ${name} deleted`)
      queryClient.invalidateQueries({ queryKey: ['ops', 'status'] })
      setPendingName(null)
    },
    onError: (error: Error) => toast.danger(friendlyErrorMessage(error, 'Could not delete the backup.')),
  })

  async function handleDownload(backup: BackupItem) {
    setDownloadingName(backup.name)
    try {
      await downloadBackup(backup.name)
    } catch (error) {
      // 410 (plaintext archive) and 404 surface the backend's message via
      // ApiError; anything else falls back to a friendly sentence.
      toast.danger(friendlyErrorMessage(error, 'Could not download the backup.'))
    } finally {
      setDownloadingName(null)
    }
  }

  if (items.length === 0) {
    return (
      <div role="status" className="flex flex-col items-center px-4 py-8 text-center">
        <div
          aria-hidden="true"
          className="mb-3 flex size-9 items-center justify-center rounded-lg bg-default text-muted-foreground"
        >
          <PackageOpenIcon className="size-4" />
        </div>
        <h3 className="text-sm font-medium">No backups yet</h3>
        <p className="mt-1 max-w-xs text-sm text-muted-foreground">
          Backup archives (.tar.gz / .zip) in the backup directory will be listed here.
        </p>
      </div>
    )
  }

  return (
    <>
      <Table variant="secondary">
        <Table.ScrollContainer>
          <Table.Content aria-label="Backups" selectionMode="none">
            <Table.Header>
              <Table.Column isRowHeader>Name</Table.Column>
              <Table.Column className="text-end">Size</Table.Column>
              <Table.Column>Modified</Table.Column>
              <Table.Column className="w-24">
                <span className="sr-only">Actions</span>
              </Table.Column>
            </Table.Header>
            <Table.Body>
              {items.map((backup) => (
                <Table.Row key={backup.name} id={backup.name}>
                  <Table.Cell className="max-w-[220px] font-mono text-xs sm:max-w-[320px]">
                    <span className="block truncate" title={backup.name}>
                      {backup.name}
                    </span>
                    {backup.encrypted === true && (
                      <Chip color="success" variant="soft" size="sm" className="mt-1">
                        Encrypted
                      </Chip>
                    )}
                  </Table.Cell>
                  <Table.Cell className="whitespace-nowrap text-right font-mono text-xs">
                    {backup.sizeHuman ?? '—'}
                  </Table.Cell>
                  <Table.Cell className="whitespace-nowrap text-muted-foreground">
                    {formatDateTime(backup.modifiedAt)}
                  </Table.Cell>
                  <Table.Cell>
                    <div className="flex justify-end gap-1">
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Download backup ${backup.name}`}
                        disabled={downloadingName === backup.name}
                        onClick={() => void handleDownload(backup)}
                      >
                        {downloadingName === backup.name ? (
                          <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
                        ) : (
                          <DownloadIcon aria-hidden="true" />
                        )}
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label={`Delete backup ${backup.name}`}
                        onClick={() => setPendingName(backup.name)}
                      >
                        <Trash2Icon aria-hidden="true" />
                      </Button>
                    </div>
                    </Table.Cell>
                  </Table.Row>
                ))}
              </Table.Body>
            </Table.Content>
          </Table.ScrollContainer>
        </Table>

      <AlertDialog
        open={pendingName !== null}
        onOpenChange={(open) => !open && setPendingName(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete backup {pendingName}?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently removes the archive from disk. It cannot be restored.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep backup</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={mutation.isPending}
              onClick={(event) => {
                event.preventDefault()
                if (pendingName) mutation.mutate(pendingName)
              }}
            >
              {mutation.isPending ? 'Deleting…' : 'Delete backup'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
