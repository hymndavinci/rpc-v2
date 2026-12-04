import { useState, type FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CheckIcon, ChevronDownIcon, CopyIcon, FolderIcon, TerminalIcon } from 'lucide-react'
import { toast } from '@heroui/react'

import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { createBackup, type BackupFormat, type BackupMode } from '@/api/ops'
import { friendlyErrorMessage } from '@/lib/errors'

const MODE_DESCRIPTIONS: Record<BackupMode, string> = {
  full: 'Full backup includes all runtime modules (commands, dashboard, web, worker, data, streaming, events), root config files (.env, package.json), and optional folders (config, storage, sessions, public).',
  core: 'Core only creates a lighter archive with essential runtime folders (commands, dashboard, web, worker, data, utils, music, quests, cloner, bin) and root config files, skipping optional folders.',
}

/**
 * Creates a plain backup archive (.tar.gz or .zip) without encryption.
 */
export function BackupCreateForm({ backupDir }: { backupDir?: string } = {}) {
  const queryClient = useQueryClient()
  const [mode, setMode] = useState<BackupMode>('full')
  const [format, setFormat] = useState<BackupFormat>('tar.gz')
  const [copiedDir, setCopiedDir] = useState(false)
  const [restoreOpen, setRestoreOpen] = useState(false)

  const mutation = useMutation({
    mutationFn: () => createBackup({ mode, format }),
    onSuccess: (data) => {
      toast.success(`Backup ${data.backup.name} created`)
      queryClient.invalidateQueries({ queryKey: ['ops', 'status'] })
    },
    onError: (mutationError: Error) =>
      toast.danger(friendlyErrorMessage(mutationError, 'Could not create the backup.')),
  })

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    mutation.mutate()
  }

  async function handleCopyDir() {
    if (!backupDir) return
    try {
      await navigator.clipboard.writeText(backupDir)
      setCopiedDir(true)
      toast.success('Backup directory copied')
      window.setTimeout(() => setCopiedDir(false), 1500)
    } catch {
      toast.danger('Could not copy to clipboard.')
    }
  }

  return (
    <div className="space-y-3">
      <form onSubmit={handleSubmit} className="space-y-2">
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-40">
            <label htmlFor="backup-mode" className="mb-1 block text-xs font-medium text-muted-foreground">
              Backup mode
            </label>
            <Select
              value={mode}
              onValueChange={(value) => setMode(value === 'core' ? 'core' : 'full')}
              disabled={mutation.isPending}
            >
              <SelectTrigger id="backup-mode" className="w-full" aria-label="Backup mode">
                <SelectValue placeholder="Select mode" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="full">Full backup</SelectItem>
                <SelectItem value="core">Core only</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="min-w-32">
            <label htmlFor="backup-format" className="mb-1 block text-xs font-medium text-muted-foreground">
              Format
            </label>
            <Select
              value={format}
              onValueChange={(value) => setFormat(value === 'zip' ? 'zip' : 'tar.gz')}
              disabled={mutation.isPending}
            >
              <SelectTrigger id="backup-format" className="w-full" aria-label="Backup format">
                <SelectValue placeholder="Select format" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="tar.gz">.tar.gz</SelectItem>
                <SelectItem value="zip">.zip</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <Button type="submit" disabled={mutation.isPending}>
            {mutation.isPending ? 'Creating…' : 'Create backup'}
          </Button>
        </div>

        <p id="backup-create-hint" className="text-xs leading-relaxed text-muted-foreground">
          {MODE_DESCRIPTIONS[mode]} Saved as an unencrypted{' '}
          <code className="font-mono text-foreground">.{format}</code> archive.
        </p>
      </form>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-[3px] border border-separator bg-secondary/40 px-3 py-2 text-xs">
        {backupDir ? (
          <div className="flex min-w-0 items-center gap-2">
            <FolderIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="shrink-0 font-medium text-muted-foreground">Directory:</span>
            <code className="truncate font-mono font-medium text-foreground" title={backupDir}>
              {backupDir}
            </code>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="Copy backup directory path"
              onClick={() => void handleCopyDir()}
            >
              {copiedDir ? (
                <CheckIcon aria-hidden="true" className="size-3.5 text-success" />
              ) : (
                <CopyIcon aria-hidden="true" className="size-3.5" />
              )}
            </Button>
          </div>
        ) : (
          <span className="font-medium text-muted-foreground">Restore instructions</span>
        )}

        <button
          type="button"
          onClick={() => setRestoreOpen((open) => !open)}
          aria-expanded={restoreOpen}
          aria-controls="backup-restore-guide"
          className="inline-flex items-center gap-1 rounded-[3px] border border-transparent px-2 py-0.5 text-xs font-medium text-foreground transition-colors hover:border-separator hover:bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <TerminalIcon aria-hidden="true" className="size-3.5" />
          How to restore
          <ChevronDownIcon
            aria-hidden="true"
            className={`size-3.5 transition-transform ${restoreOpen ? 'rotate-180' : ''}`}
          />
        </button>
      </div>

      {restoreOpen && (
        <div
          id="backup-restore-guide"
          className="space-y-2 rounded-[3px] border border-separator bg-secondary/40 p-3 text-xs text-muted-foreground"
        >
          <p className="font-medium text-foreground">
            Stop the bot before restoring, then extract the downloaded archive into the project root
            or run the restore helper script:
          </p>
          <div className="space-y-1.5 font-mono text-xs text-foreground">
            <p className="rounded-[3px] border border-separator bg-card px-2.5 py-1.5">
              tar -xzf &lt;backup-file&gt;.tar.gz
            </p>
            <p className="rounded-[3px] border border-separator bg-card px-2.5 py-1.5">
              unzip &lt;backup-file&gt;.zip
            </p>
            <p className="rounded-[3px] border border-separator bg-card px-2.5 py-1.5">
              node scripts/restore-backup.js &lt;backup-file&gt;
            </p>
          </div>
        </div>
      )}
    </div>
  )
}
