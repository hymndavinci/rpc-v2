import { LiveLogPanel, type LiveLogQuickFilter } from '@/components/ui/live-log-panel'

interface QuestLogPanelProps {
  /** Full log snapshot from each poll; rendered as-is (tail-capped). */
  logs: string[]
  onClear?: () => void
  clearPending?: boolean
}

const QUEST_LOG_FILTERS: LiveLogQuickFilter[] = [
  { id: 'all', label: 'All', match: () => true },
  {
    id: 'progress',
    label: 'Progress',
    match: (line) =>
      /\b(progress|heartbeat|enrolling|processing|task:|continuing|resynced)\b|\d+\s*\/\s*\d+s?/i.test(
        line,
      ),
  },
  {
    id: 'completed',
    label: 'Completed',
    match: (line) => /\b(completed|complete|claimed|finished|berhasil)\b|✅/i.test(line),
  },
  {
    id: 'errors',
    label: 'Errors',
    match: (line) => /\b(error|fail|failed|gagal|critical|unsupported)\b|❌/i.test(line),
  },
]

/**
 * Live quest log stream backed by the shared LiveLogPanel with quest-specific
 * quick-filters, auto-scroll control, copy/download, and clear confirmation.
 */
export function QuestLogPanel({ logs, onClear, clearPending = false }: QuestLogPanelProps) {
  return (
    <LiveLogPanel
      title="Quest logs"
      description="Streaming from the active account."
      logs={logs}
      emptyMessage="No log output yet. Start a quest run to see live activity here."
      onClear={onClear}
      clearPending={clearPending}
      downloadFilename="quest-logs.log"
      quickFilters={QUEST_LOG_FILTERS}
    />
  )
}
