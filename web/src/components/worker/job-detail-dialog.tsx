import { useState } from 'react'
import { AlertCircleIcon, CheckIcon, CopyIcon } from 'lucide-react'
import { toast } from '@heroui/react'

import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { JobStatusBadge } from './job-status-badge'
import { useWorkerJob, type WorkerJob } from '@/api/worker'
import { formatDateTime, formatDuration } from '@/lib/format'
import { friendlyErrorMessage } from '@/lib/errors'

function toMs(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null
  const ms = new Date(value).getTime()
  return Number.isNaN(ms) ? null : ms
}

function CopyButton({
  label,
  value,
  toastMessage,
}: {
  label: string
  value: string
  toastMessage: string
}) {
  const [copied, setCopied] = useState(false)

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      toast.success(toastMessage)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      toast.danger('Could not copy to clipboard.')
    }
  }

  return (
    <Button
      type="button"
      variant="outline"
      size="xs"
      onClick={() => void handleCopy()}
    >
      {copied ? (
        <CheckIcon aria-hidden="true" className="size-3 text-success" />
      ) : (
        <CopyIcon aria-hidden="true" className="size-3" />
      )}
      {copied ? 'Copied' : label}
    </Button>
  )
}

function Overview({ job }: { job: WorkerJob }) {
  const started = toMs(job.startedAt)
  const finished = toMs(job.finishedAt)
  const duration =
    started !== null && finished !== null
      ? formatDuration((finished - started) / 1000)
      : started !== null
        ? 'Running…'
        : '—'

  const entries: Array<[string, string]> = [
    ['Type', job.type || '—'],
    ['Created', formatDateTime(job.createdAt)],
    ['Started', formatDateTime(job.startedAt)],
    ['Finished', formatDateTime(job.finishedAt)],
    ['Duration', duration],
  ]

  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {entries.map(([label, value]) => (
        <div key={label} className="min-w-0 rounded-[3px] border border-separator bg-secondary/40 px-2.5 py-2">
          <dt className="text-xs font-medium text-muted-foreground">
            {label}
          </dt>
          <dd className="mt-0.5 truncate font-mono text-xs font-semibold tabular-nums" title={value}>
            {value}
          </dd>
        </div>
      ))}
    </dl>
  )
}

function JsonSection({ title, content }: { title: string; content: string }) {
  return (
    <section>
      <h3 className="mb-1.5 text-xs font-semibold text-muted-foreground">
        {title}
      </h3>
      <pre className="max-h-56 overflow-auto rounded-[3px] border border-separator bg-secondary/40 p-3 font-mono text-xs leading-relaxed">
        {content}
      </pre>
    </section>
  )
}

interface JobDetailDialogProps {
  jobId: string | null
  onOpenChange: (open: boolean) => void
}

export function JobDetailDialog({ jobId, onOpenChange }: JobDetailDialogProps) {
  const open = jobId !== null
  const query = useWorkerJob(open ? jobId : null)
  const job = query.data?.job

  const errorText = job?.error ? String(job.error) : null
  const logs = job?.logs?.length ? job.logs.join('\n') : null
  const result = job?.result && Object.keys(job.result).length > 0
    ? JSON.stringify(job.result, null, 2)
    : null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
            <DialogTitle className="font-mono text-base break-all">
              Job {jobId}
            </DialogTitle>
            {jobId && (
              <CopyButton label="Copy ID" value={jobId} toastMessage="Job ID copied" />
            )}
          </div>
          <DialogDescription>
            {query.isPending && 'Loading job details…'}
            {!query.isPending && !query.isError && job && (
              <span className="flex flex-wrap items-center gap-2">
                <JobStatusBadge status={job.status} />
                <span>{formatDateTime(job.createdAt)}</span>
                {(job.status === 'queued' || job.status === 'processing') && (
                  <span className="text-xs text-muted-foreground">· Live updating</span>
                )}
              </span>
            )}
            {query.isError && 'Could not load this job.'}
          </DialogDescription>
        </DialogHeader>

        {query.isPending && (
          <div className="space-y-2" aria-busy="true">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-24 w-full" />
          </div>
        )}

        {query.isError && (
          <>
            <Alert variant="destructive">
              <AlertCircleIcon />
              <AlertTitle>Failed to load job</AlertTitle>
              <AlertDescription>{friendlyErrorMessage(query.error, 'Could not load this job.')}</AlertDescription>
            </Alert>
            <Button variant="outline" size="sm" onClick={() => query.refetch()}>
              Retry
            </Button>
          </>
        )}

        {job && (
          <div className="-my-1 max-h-[60vh] space-y-4 overflow-y-auto pr-1">
            <Overview job={job} />

            {errorText && (
              <Alert variant="destructive">
                <AlertCircleIcon aria-hidden="true" />
                <div className="flex items-center justify-between gap-2">
                  <AlertTitle>Job error</AlertTitle>
                  <CopyButton
                    label="Copy Error"
                    value={errorText}
                    toastMessage="Job error copied"
                  />
                </div>
                <AlertDescription>
                  <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-words font-mono text-xs leading-relaxed">
                    {errorText}
                  </pre>
                </AlertDescription>
              </Alert>
            )}

            {result && <JsonSection title="Result" content={result} />}
            {logs && (
              <section>
                <div className="mb-1.5 flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-muted-foreground">
                    Logs
                  </h3>
                  <CopyButton
                    label="Copy Logs"
                    value={logs}
                    toastMessage="Job logs copied"
                  />
                </div>
                <pre className="max-h-56 overflow-auto rounded-[3px] border border-separator bg-secondary/40 p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap">
                  {logs}
                </pre>
              </section>
            )}
            {!result && !logs && !errorText && (
              <p className="text-sm text-muted-foreground">No output recorded for this job.</p>
            )}
          </div>
        )}

        <DialogFooter>
          <DialogClose asChild>
            <Button variant="outline">Close</Button>
          </DialogClose>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
