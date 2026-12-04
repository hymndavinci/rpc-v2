import { useState } from 'react'
import { ChevronDownIcon, RotateCwIcon, TerminalIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Skeleton } from '@/components/ui/skeleton'
import { useDebugRoutes, useDebugRuntime } from '@/api/ops'

function DebugBlock({
  title,
  state,
}: {
  title: string
  state: { status: string; body: string | null; error: string | null; retry: () => void }
}) {
  return (
    <section>
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <h2 className="text-xs font-semibold text-muted-foreground">
          {title}
        </h2>
        {state.status === 'error' && (
          <Button variant="ghost" size="xs" onClick={state.retry}>
            <RotateCwIcon aria-hidden="true" />
            Retry
          </Button>
        )}
      </div>
      {state.status === 'pending' ? (
        <Skeleton className="h-32 w-full rounded-[3px]" aria-hidden="true" />
      ) : state.error ? (
        <p className="rounded-[3px] border border-destructive/40 bg-destructive/10 p-3 font-mono text-xs text-destructive">
          {state.error}
        </p>
      ) : (
        <pre className="max-h-64 overflow-auto rounded-[3px] border border-separator bg-secondary/40 p-3 font-mono text-xs leading-relaxed">
          {state.body ?? ''}
        </pre>
      )}
    </section>
  )
}

export function DebugPanel() {
  const [open, setOpen] = useState(false)
  const runtime = useDebugRuntime(open)
  const routes = useDebugRoutes(open)

  const routesBody = routes.data
    ? JSON.stringify(
        {
          count: routes.data.count ?? routes.data.routes?.length ?? 0,
          routes: (routes.data.routes ?? []).map(
            (route) => `${(route.methods ?? []).join('/')} ${route.path}`,
          ),
        },
        null,
        2,
      )
    : null

  return (
    <section
      aria-label="Debug diagnostics"
      className="overflow-hidden rounded-[4px] border border-border bg-card shadow-xs"
    >
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls="debug-panel-content"
        className="flex w-full items-center justify-between gap-2 px-4 py-3 text-left transition-colors hover:bg-secondary/40 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        <span className="flex items-center gap-2 text-[15px] font-semibold tracking-tight text-foreground">
          <TerminalIcon aria-hidden="true" className="size-4 text-muted-foreground" />
          Debug diagnostics
        </span>
        <ChevronDownIcon
          aria-hidden="true"
          className={`size-4 text-muted-foreground transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div id="debug-panel-content" className="space-y-3 border-t border-separator px-4 py-3">
          <DebugBlock
            title="Runtime"
            state={{
              status: runtime.isPending ? 'pending' : runtime.isError ? 'error' : 'success',
              body: runtime.data ? JSON.stringify(runtime.data, null, 2) : null,
              error: runtime.isError ? runtime.error.message : null,
              retry: () => runtime.refetch(),
            }}
          />
          <DebugBlock
            title={`Routes (${routes.data?.count ?? routes.data?.routes?.length ?? '…'})`}
            state={{
              status: routes.isPending ? 'pending' : routes.isError ? 'error' : 'success',
              body: routesBody,
              error: routes.isError ? routes.error.message : null,
              retry: () => routes.refetch(),
            }}
          />
        </div>
      )}
    </section>
  )
}
