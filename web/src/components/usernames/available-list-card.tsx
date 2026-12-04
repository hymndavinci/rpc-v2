import { useEffect, useRef, useState } from 'react'
import {
  AtSignIcon,
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  Trash2Icon,
  TriangleAlertIcon,
} from 'lucide-react'
import { toast } from '@heroui/react'

import type { AvailableUsernameEntry } from '@/api/username-watch'
import { EmptyState } from '@/components/commands/list-states'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { ScrollArea } from '@/components/ui/scroll-area'
import { formatDateTime, formatNumber } from '@/lib/format'
import { copyToClipboard } from './watch-helpers'

interface AvailableListCardProps {
  available: AvailableUsernameEntry[]
  clearing: boolean
  onClearAvailable: () => void
}

export function AvailableListCard({
  available,
  clearing,
  onClearAvailable,
}: AvailableListCardProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null)
  const copyTimerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  const flashCopied = (key: string) => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current)
    }
    setCopiedKey(key)
    copyTimerRef.current = window.setTimeout(() => {
      setCopiedKey(null)
      copyTimerRef.current = null
    }, 1500)
  }

  const handleCopyOne = async (username: string) => {
    const ok = await copyToClipboard(username)
    if (ok) {
      flashCopied(username)
      toast.success(`Copied ${username}`)
    } else {
      toast.danger('Could not copy to clipboard.')
    }
  }

  const handleCopyAll = async () => {
    if (available.length === 0) return
    const text = available.map((entry) => entry.username).join('\n')
    const ok = await copyToClipboard(text)
    if (ok) {
      flashCopied('__all__')
      toast.success(`Copied ${formatNumber(available.length)} usernames`)
    } else {
      toast.danger('Could not copy usernames to clipboard.')
    }
  }

  return (
    <Card className="flex flex-col gap-0 overflow-hidden p-0">
      <CardHeader className="border-b border-separator px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <CardTitle as="h2">Available Usernames</CardTitle>
              <Badge
                variant={available.length > 0 ? 'default' : 'secondary'}
                className="font-mono tabular-nums"
              >
                {formatNumber(available.length)}
              </Badge>
            </div>
            <CardDescription>
              Confirmed unclaimed Discord handles discovered by the watcher.
            </CardDescription>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={available.length === 0}
              onClick={() => void handleCopyAll()}
            >
              {copiedKey === '__all__' ? (
                <CheckIcon aria-hidden="true" className="size-3.5 text-success" />
              ) : (
                <CopyIcon aria-hidden="true" className="size-3.5" />
              )}
              Copy All
            </Button>

            <Button asChild variant="outline" size="xs">
              <a
                href="/api/username-watch/export?type=available"
                download="available-usernames.txt"
              >
                <DownloadIcon aria-hidden="true" className="size-3.5" />
                Export .txt
              </a>
            </Button>

            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={clearing || available.length === 0}
                  className="text-destructive hover:text-destructive"
                >
                  <Trash2Icon aria-hidden="true" className="size-3.5" />
                  Clear
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent size="sm">
                <AlertDialogHeader>
                  <AlertDialogMedia>
                    <TriangleAlertIcon aria-hidden="true" />
                  </AlertDialogMedia>
                  <AlertDialogTitle>Clear available usernames?</AlertDialogTitle>
                  <AlertDialogDescription>
                    All {formatNumber(available.length)} discovered available{' '}
                    {available.length === 1 ? 'username' : 'usernames'} will be removed
                    from this list. Export a backup first if needed.
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>Cancel</AlertDialogCancel>
                  <AlertDialogAction
                    variant="destructive"
                    disabled={clearing}
                    onClick={onClearAvailable}
                  >
                    Clear list
                  </AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        </div>
      </CardHeader>

      <CardContent className="p-4">
        {available.length === 0 ? (
          <EmptyState
            icon={AtSignIcon}
            title="No available usernames found yet"
            description="Generate a queue and start the watcher, or run an instant check. Any open handles will appear here immediately."
          />
        ) : (
          <ScrollArea className="max-h-72 rounded-[3px] border border-separator bg-background">
            <ul role="list" className="divide-y divide-separator">
              {available.map((entry) => {
                const isCopied = copiedKey === entry.username
                return (
                  <li
                    key={`${entry.username}-${entry.foundAt}`}
                    className="flex items-center justify-between gap-3 px-3 py-2 transition-colors hover:bg-secondary/40"
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        aria-hidden="true"
                        className="size-2 shrink-0 rounded-[1px] bg-status-online"
                      />
                      <span className="truncate font-mono text-sm font-semibold text-foreground">
                        {entry.username}
                      </span>
                      {entry.accountIndex !== null && (
                        <Badge variant="secondary" className="font-mono text-xs tabular-nums">
                          #{entry.accountIndex + 1}
                        </Badge>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      <span className="hidden font-mono text-xs tabular-nums text-muted-foreground sm:inline">
                        {formatDateTime(entry.foundAt)}
                      </span>
                      <Button
                        type="button"
                        variant="outline"
                        size="xs"
                        onClick={() => void handleCopyOne(entry.username)}
                        aria-label={`Copy ${entry.username}`}
                      >
                        {isCopied ? (
                          <>
                            <CheckIcon aria-hidden="true" className="size-3 text-success" />
                            Copied
                          </>
                        ) : (
                          <>
                            <CopyIcon aria-hidden="true" className="size-3" />
                            Copy
                          </>
                        )}
                      </Button>
                    </div>
                  </li>
                )
              })}
            </ul>
          </ScrollArea>
        )}
      </CardContent>
    </Card>
  )
}
