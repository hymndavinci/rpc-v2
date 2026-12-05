import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { toast } from '@heroui/react'
import {
  ArrowDownIcon,
  ArrowDownToLineIcon,
  CheckIcon,
  CopyIcon,
  DownloadIcon,
  LoaderCircleIcon,
  SearchIcon,
  Trash2Icon,
  TriangleAlertIcon,
  XIcon,
} from 'lucide-react'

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
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

const MAX_KEPT_LOG_LINES = 500
const NEAR_BOTTOM_PX = 48

export interface LiveLogQuickFilter {
  id: string
  label: string
  match: (line: string) => boolean
}

interface LiveLogPanelProps {
  title: string
  description: string
  logs: string[]
  emptyMessage?: string
  onClear?: () => void
  clearPending?: boolean
  downloadFilename?: string
  quickFilters?: LiveLogQuickFilter[]
}

const ERROR_LINE_RE =
  /\b(error|err|fail|failed|failure|gagal|critical|fatal|exception|crash)\b|❌/i
const WARN_LINE_RE =
  /\b(warn|warning|reconnect|reconnecting|retry|resync|resynced|timeout|disconnect|disconnected|stopped|stopping)\b|⚠/i
const SUCCESS_LINE_RE =
  /\b(live|streaming|completed|complete|berhasil|success|connected|ready|started)\b|✅/i

const DEFAULT_QUICK_FILTERS: LiveLogQuickFilter[] = [
  { id: 'all', label: 'All', match: () => true },
  { id: 'errors', label: 'Errors', match: (line) => ERROR_LINE_RE.test(line) },
]

function getLogLineToneClass(line: string): string {
  if (ERROR_LINE_RE.test(line)) return 'text-destructive'
  if (WARN_LINE_RE.test(line)) return 'text-warning-text'
  if (SUCCESS_LINE_RE.test(line)) return 'text-success'
  return 'text-foreground/90'
}

export function LiveLogPanel({
  title,
  description,
  logs,
  emptyMessage = 'No log output yet.',
  onClear,
  clearPending = false,
  downloadFilename = 'live-logs.log',
  quickFilters,
}: LiveLogPanelProps) {
  const filters =
    quickFilters && quickFilters.length > 0 ? quickFilters : DEFAULT_QUICK_FILTERS
  const defaultFilterId = filters[0]?.id ?? 'all'

  const [search, setSearch] = useState('')
  const [activeFilterId, setActiveFilterId] = useState<string>(defaultFilterId)
  const [autoScroll, setAutoScroll] = useState(true)
  const [isScrolledUp, setIsScrolledUp] = useState(false)
  const [copied, setCopied] = useState(false)

  const scrollRef = useRef<HTMLDivElement>(null)
  const copyTimerRef = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
    },
    [],
  )

  const lines = useMemo(
    () => (Array.isArray(logs) ? logs.slice(-MAX_KEPT_LOG_LINES) : []),
    [logs],
  )

  const activeFilter =
    filters.find((filter) => filter.id === activeFilterId) ?? filters[0]

  const filteredLines = useMemo(() => {
    const query = search.trim().toLowerCase()
    return lines.filter((line) => {
      if (activeFilter && !activeFilter.match(line)) return false
      if (query !== '' && !line.toLowerCase().includes(query)) return false
      return true
    })
  }, [lines, activeFilter, search])

  const scrollToBottom = useCallback((behavior: ScrollBehavior = 'auto') => {
    const el = scrollRef.current
    if (!el) return
    el.scrollTo({ top: el.scrollHeight, behavior })
    setIsScrolledUp(false)
  }, [])

  useEffect(() => {
    if (!autoScroll || isScrolledUp) return
    const el = scrollRef.current
    if (!el) return
    el.scrollTop = el.scrollHeight
  }, [filteredLines.length, autoScroll, isScrolledUp])

  const handleScroll = () => {
    const el = scrollRef.current
    if (!el) return
    const distance = el.scrollHeight - el.scrollTop - el.clientHeight
    setIsScrolledUp(distance > NEAR_BOTTOM_PX)
  }

  const handleToggleAutoScroll = () => {
    setAutoScroll((prev) => {
      const next = !prev
      if (next) {
        window.requestAnimationFrame(() => scrollToBottom('smooth'))
      }
      return next
    })
  }

  const handleJumpToBottom = () => {
    setAutoScroll(true)
    scrollToBottom('smooth')
  }

  const handleCopy = async () => {
    const payload = filteredLines.join('\n')
    if (payload === '') return
    try {
      await navigator.clipboard.writeText(payload)
      setCopied(true)
      toast.success(
        `Copied ${filteredLines.length} log ${filteredLines.length === 1 ? 'line' : 'lines'}`,
      )
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current)
      copyTimerRef.current = window.setTimeout(() => {
        copyTimerRef.current = null
        setCopied(false)
      }, 1500)
    } catch {
      toast.danger('Could not copy logs to clipboard.')
    }
  }

  const handleDownload = () => {
    if (lines.length === 0) return
    const payload = (filteredLines.length > 0 ? filteredLines : lines).join('\n')
    const blob = new Blob([payload], { type: 'text/plain;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = downloadFilename.endsWith('.log')
      ? downloadFilename
      : `${downloadFilename}.log`
    document.body.appendChild(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  const isFiltered =
    search.trim() !== '' || (activeFilter !== undefined && activeFilter.id !== defaultFilterId)
  const showJumpPill = filteredLines.length > 0 && (!autoScroll || isScrolledUp)

  return (
    <Card className="gap-0 overflow-hidden p-0">
      <CardHeader className="border-b border-separator bg-secondary/40 px-4 py-3">
        <CardTitle as="h2">{title}</CardTitle>
        <CardDescription className="flex flex-wrap items-center gap-2">
          <span>{description}</span>
          <Badge variant="outline" aria-label={`${filteredLines.length} of ${lines.length} log lines`}>
            {isFiltered
              ? `${filteredLines.length} / ${lines.length} lines`
              : `${lines.length} ${lines.length === 1 ? 'line' : 'lines'}`}
          </Badge>
        </CardDescription>
        <CardAction>
          <div className="flex flex-wrap items-center justify-start gap-1.5 sm:justify-end">
            <Button
              type="button"
              size="xs"
              variant={autoScroll && !isScrolledUp ? 'default' : 'outline'}
              onClick={handleToggleAutoScroll}
              aria-pressed={autoScroll}
              title={autoScroll ? 'Pause auto-scroll' : 'Enable auto-scroll'}
            >
              <ArrowDownToLineIcon aria-hidden="true" className="size-3.5" />
              Auto-scroll
            </Button>
            <div className="inline-flex items-center gap-1" role="group" aria-label="Log actions">
              <Button
                type="button"
                size="icon-sm"
                variant="outline"
                onClick={() => void handleCopy()}
                disabled={filteredLines.length === 0}
                aria-label="Copy visible logs"
                title="Copy visible logs"
              >
                {copied ? (
                  <CheckIcon aria-hidden="true" className="size-3.5 text-success" />
                ) : (
                  <CopyIcon aria-hidden="true" className="size-3.5" />
                )}
              </Button>
              <Button
                type="button"
                size="icon-sm"
                variant="outline"
                onClick={handleDownload}
                disabled={lines.length === 0}
                aria-label="Download logs as .log file"
                title="Download .log"
              >
                <DownloadIcon aria-hidden="true" className="size-3.5" />
              </Button>
              {onClear && (
                <AlertDialog>
                  <AlertDialogTrigger asChild>
                    <Button
                      type="button"
                      size="icon-sm"
                      variant="ghost"
                      disabled={clearPending || lines.length === 0}
                      aria-label="Clear logs"
                      title="Clear logs"
                    >
                      {clearPending ? (
                        <LoaderCircleIcon aria-hidden="true" className="size-3.5 animate-spin" />
                      ) : (
                        <Trash2Icon aria-hidden="true" className="size-3.5" />
                      )}
                    </Button>
                  </AlertDialogTrigger>
                  <AlertDialogContent size="sm">
                    <AlertDialogHeader>
                      <AlertDialogMedia>
                        <TriangleAlertIcon aria-hidden="true" />
                      </AlertDialogMedia>
                      <AlertDialogTitle>Clear {title.toLowerCase()}?</AlertDialogTitle>
                      <AlertDialogDescription>
                        The in-memory log buffer for the active account will be wiped. This cannot be
                        undone.
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                      <AlertDialogCancel>Cancel</AlertDialogCancel>
                      <AlertDialogAction
                        variant="destructive"
                        onClick={onClear}
                        disabled={clearPending}
                      >
                        {clearPending && (
                          <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
                        )}
                        Clear logs
                      </AlertDialogAction>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>
              )}
            </div>
          </div>
        </CardAction>
      </CardHeader>

      <CardContent className="space-y-3 p-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 sm:max-w-xs">
            <SearchIcon
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Filter logs…"
              aria-label={`Filter ${title.toLowerCase()}`}
              className="h-8 pr-7 pl-8 font-mono text-xs"
            />
            {search !== '' && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear log filter"
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded-[3px] p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring"
              >
                <XIcon aria-hidden="true" className="size-3.5" />
              </button>
            )}
          </div>

          <div
            role="group"
            aria-label="Quick log filters"
            className="flex flex-wrap items-center gap-1.5"
          >
            {filters.map((filter) => {
              const active = activeFilter?.id === filter.id
              return (
                <button
                  key={filter.id}
                  type="button"
                  onClick={() => setActiveFilterId(filter.id)}
                  aria-pressed={active}
                  className={cn(
                    'inline-flex h-7 items-center rounded-[3px] border px-2.5 font-sans text-xs font-medium transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                    active
                      ? 'border-primary bg-primary text-primary-foreground'
                      : 'border-border bg-card text-muted-foreground hover:bg-secondary hover:text-foreground',
                  )}
                >
                  {filter.label}
                </button>
              )
            })}
          </div>
        </div>

        <div className="relative">
          <div
            ref={scrollRef}
            onScroll={handleScroll}
            aria-label={`${title} output`}
            className="h-80 overflow-y-auto rounded-[4px] border border-border bg-secondary/35 p-3 font-mono text-xs leading-relaxed"
          >
            {lines.length === 0 ? (
              <p className="font-sans text-xs text-muted-foreground">{emptyMessage}</p>
            ) : filteredLines.length === 0 ? (
              <div className="flex flex-col items-start gap-2 font-sans text-xs text-muted-foreground">
                <p>No log lines match the current filter.</p>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => {
                    setSearch('')
                    setActiveFilterId(defaultFilterId)
                  }}
                >
                  Reset filters
                </Button>
              </div>
            ) : (
              filteredLines.map((line, index) => (
                <p
                  key={`${index}-${line}`}
                  className={cn('wrap-anywhere whitespace-pre-wrap', getLogLineToneClass(line))}
                >
                  {line}
                </p>
              ))
            )}
          </div>

          {showJumpPill && (
            <button
              type="button"
              onClick={handleJumpToBottom}
              className="absolute right-4 bottom-3 inline-flex items-center gap-1.5 rounded-[3px] border border-primary bg-primary px-2.5 py-1.5 font-sans text-xs font-medium text-primary-foreground shadow-[0_4px_12px_rgba(17,19,21,0.16)] transition-colors duration-150 hover:bg-primary/90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              <ArrowDownIcon aria-hidden="true" className="size-3.5" />
              Jump to bottom
            </button>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
