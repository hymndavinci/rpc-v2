import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'

const IS_MAC =
  typeof navigator !== 'undefined' &&
  /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent)

const SHORTCUTS = [
  {
    keys: IS_MAC ? ['⌘', 'K'] : ['Ctrl', 'K'],
    label: 'Open command palette',
    detail: 'Jump to any module, trigger quick actions, or switch accounts.',
  },
  {
    keys: IS_MAC ? ['⌘', 'S'] : ['Ctrl', 'S'],
    label: 'Save active form',
    detail: 'Commits unsaved changes on configuration pages.',
  },
  {
    keys: ['?'],
    label: 'Open shortcuts & guide',
    detail: 'Available anywhere outside text inputs.',
  },
  {
    keys: ['Esc'],
    label: 'Close overlay',
    detail: 'Dismisses the command palette or active dialog.',
  },
] as const

const RPC_PLACEHOLDERS = [
  { token: '{wib_full}', description: 'Live WIB date and time string' },
  { token: '{worker_ms}', description: 'Current gateway / worker latency in ms' },
  { token: '{uptime}', description: 'Selfbot process uptime' },
] as const

const STREAM_MODES = [
  {
    mode: 'Go Live',
    description: 'Broadcasts a screen-share stream badge inside the target voice channel.',
  },
  {
    mode: 'Camera',
    description: 'Broadcasts a video/camera feed badge with automatic reconnect.',
  },
] as const

interface OperatorHelpDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
}

/** Concise keyboard shortcuts and operator reference dialog (`?`). */
export function OperatorHelpDialog({ open, onOpenChange }: OperatorHelpDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Shortcuts &amp; Operator Reference</DialogTitle>
          <DialogDescription>
            Keyboard navigation and common tokens used across bunnyjellycat modules.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-xs">
          <section aria-labelledby="help-shortcuts-heading">
            <h3
              id="help-shortcuts-heading"
              className="mb-2 text-xs font-semibold text-foreground"
            >
              Keyboard shortcuts
            </h3>
            <ul className="divide-y divide-separator rounded-[3px] border border-border bg-background">
              {SHORTCUTS.map((item) => (
                <li
                  key={item.label}
                  className="flex items-start justify-between gap-3 px-3 py-2"
                >
                  <div className="min-w-0">
                    <div className="font-medium text-foreground">{item.label}</div>
                    <div className="text-muted-foreground">{item.detail}</div>
                  </div>
                  <span className="flex shrink-0 items-center gap-1 pt-0.5">
                    {item.keys.map((key) => (
                      <kbd
                        key={key}
                        className="rounded-[2px] border border-border bg-card px-1.5 py-0.5 font-mono text-xs leading-none text-foreground"
                      >
                        {key}
                      </kbd>
                    ))}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="help-rpc-heading">
            <h3
              id="help-rpc-heading"
              className="mb-2 text-xs font-semibold text-foreground"
            >
              Rich Presence placeholders
            </h3>
            <ul className="divide-y divide-separator rounded-[3px] border border-border bg-background">
              {RPC_PLACEHOLDERS.map((item) => (
                <li
                  key={item.token}
                  className="flex flex-col items-start gap-1 px-3 py-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
                >
                  <code className="shrink-0 whitespace-nowrap rounded-[2px] border border-border bg-card px-1.5 py-0.5 font-mono text-xs text-foreground">
                    {item.token}
                  </code>
                  <span className="text-muted-foreground sm:text-right">
                    {item.description}
                  </span>
                </li>
              ))}
            </ul>
          </section>

          <section aria-labelledby="help-stream-heading">
            <h3
              id="help-stream-heading"
              className="mb-2 text-xs font-semibold text-foreground"
            >
              Stream Badge modes
            </h3>
            <ul className="divide-y divide-separator rounded-[3px] border border-border bg-background">
              {STREAM_MODES.map((item) => (
                <li
                  key={item.mode}
                  className="flex flex-col items-start gap-1 px-3 py-2 sm:flex-row sm:items-start sm:justify-between sm:gap-3"
                >
                  <span className="shrink-0 font-medium text-foreground">
                    {item.mode}
                  </span>
                  <span className="text-muted-foreground sm:text-right">
                    {item.description}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <DialogFooter showCloseButton />
      </DialogContent>
    </Dialog>
  )
}
