import { Suspense, lazy } from 'react'

const ThemedToaster = lazy(() =>
  import('./themed-toaster').then((m) => ({
    default: m.ThemedToaster,
  })),
)

export function LazyToaster() {
  return (
    <Suspense fallback={null}>
      <ThemedToaster />
    </Suspense>
  )
}
