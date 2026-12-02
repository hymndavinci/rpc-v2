import { StrictMode, Suspense, lazy } from 'react'
import { createRoot } from 'react-dom/client'
import {
  MutationCache,
  QueryCache,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query'
import { toast } from '@heroui/react'

import { ApiError } from '@/api/client'
import { SESSION_QUERY_KEY, type SessionState } from '@/api/session'
import './index.css'
import { AppRouter } from './router'

const ThemedToaster = lazy(() =>
  import('@/components/layout/themed-toaster').then((m) => ({
    default: m.ThemedToaster,
  })),
)

const SESSION_EXPIRED_TOAST_COOLDOWN_MS = 3_000
let lastSessionExpiredToastAt = 0

function handleUnauthorizedError(error: unknown) {
  if (!(error instanceof ApiError) || error.status !== 401) return

  const currentSession = queryClient.getQueryData<SessionState>(SESSION_QUERY_KEY)
  if (currentSession?.status === 'unauthenticated') return

  void queryClient.cancelQueries()
  queryClient.setQueryData<SessionState>(SESSION_QUERY_KEY, {
    status: 'unauthenticated',
  })

  const now = Date.now()
  if (now - lastSessionExpiredToastAt >= SESSION_EXPIRED_TOAST_COOLDOWN_MS) {
    lastSessionExpiredToastAt = now
    toast.danger('Session expired. Please sign in again.')
  }
}

const queryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: handleUnauthorizedError,
  }),
  mutationCache: new MutationCache({
    onError: handleUnauthorizedError,
  }),
  defaultOptions: {
    queries: {
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <AppRouter />
      <Suspense fallback={null}>
        <ThemedToaster />
      </Suspense>
    </QueryClientProvider>
  </StrictMode>,
)
