import { Component, type ErrorInfo, type ReactNode } from 'react'
import { AlertTriangleIcon, HouseIcon, RotateCcwIcon } from 'lucide-react'

import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'

const RELOAD_FLAG = 'page-reload-attempt'
const CHUNK_ERROR_PATTERNS = [
  'failed to fetch dynamically imported module',
  'importing a module script failed',
  'error loading dynamically imported module',
  'loading chunk',
  'dynamically imported module',
]

function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '')
  const normalized = message.toLowerCase()
  return CHUNK_ERROR_PATTERNS.some((pattern) => normalized.includes(pattern))
}

/**
 * Auto-reload once when a lazy chunk fails to load — this happens right after a
 * redeploy when the browser still holds an old index.html that references
 * deleted hashed chunks. The sessionStorage flag prevents reload loops.
 */
function shouldAutoReload(): boolean {
  try {
    if (typeof window === 'undefined') return false
    const last = Number(sessionStorage.getItem(RELOAD_FLAG) ?? '0')
    const now = Date.now()
    if (Number.isFinite(last) && now - last < 15_000) return false
    sessionStorage.setItem(RELOAD_FLAG, String(now))
    return true
  } catch {
    return false
  }
}

interface Props {
  children: ReactNode
}

interface State {
  error: Error | null
}

/** Route-level crash guard: never let one broken page blank the whole app. */
export class PageErrorBoundary extends Component<Props, State> {
  state: State = { error: null }

  static getDerivedStateFromError(error: Error): State {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Keep a breadcrumb for debugging without crashing the UI.
    console.error('[page-error]', error, info.componentStack)
  }

  componentDidUpdate(_prevProps: Props, prevState: State) {
    // The error only enters state via getDerivedStateFromError AFTER mount
    // (componentDidMount never sees it), so the auto-reload check belongs
    // here: it runs when the boundary transitions into the error state.
    if (
      !prevState.error &&
      this.state.error &&
      isChunkLoadError(this.state.error) &&
      shouldAutoReload()
    ) {
      window.location.reload()
    }
  }

  private handleRetry = () => {
    this.setState({ error: null })
  }

  private handleReload = () => {
    window.location.reload()
  }

  private handleHome = () => {
    window.location.assign('/')
  }

  render() {
    const { error } = this.state
    if (!error) return this.props.children

    return (
      <div className="flex min-h-[60vh] items-center justify-center p-6">
        <Card className="w-full max-w-md">
          <CardHeader className="gap-2">
            <span className="inline-flex w-fit items-center gap-1.5 rounded-[3px] border border-destructive/30 bg-destructive/10 px-2 py-0.5 text-xs font-medium text-destructive">
              <AlertTriangleIcon aria-hidden="true" className="size-3.5" />
              Render error
            </span>
            <CardTitle as="h2" className="text-base font-semibold tracking-tight text-foreground">
              This page failed to load
            </CardTitle>
            <CardDescription>
              Something went wrong while rendering this section. Other pages keep working.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <pre className="max-h-32 overflow-auto rounded-[3px] border border-border bg-background p-3 font-mono text-xs text-foreground">
              {error.message || 'Unknown error'}
            </pre>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={this.handleRetry}>
                <RotateCcwIcon aria-hidden="true" />
                Try again
              </Button>
              <Button size="sm" variant="outline" onClick={this.handleReload}>
                Reload page
              </Button>
              <Button size="sm" variant="ghost" onClick={this.handleHome}>
                <HouseIcon aria-hidden="true" />
                Home
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }
}
