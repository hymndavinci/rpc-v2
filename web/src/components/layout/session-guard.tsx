import { Suspense, lazy } from 'react'
import { Navigate, useLocation } from 'react-router-dom'

import { useSession } from '@/api/session'
import {
  SessionErrorScreen,
  SessionSplash,
  WaitingScreen,
} from './session-screens'

const AppLayout = lazy(() =>
  import('./app-layout').then((m) => ({ default: m.AppLayout })),
)

/**
 * Gate for every private route: renders the app shell once the session is
 * authenticated, redirects to /login when signed out, and shows dedicated
 * screens while loading, errored, or waiting for accounts.
 */
export function RequireSession() {
  const location = useLocation()
  const { data: session, isPending, isError, refetch } = useSession()

  if (isPending) return <SessionSplash />
  if (isError) return <SessionErrorScreen onRetry={() => refetch()} />

  switch (session.status) {
    case 'unauthenticated':
      return <Navigate to="/login" state={{ from: location }} replace />
    case 'waiting':
      return <WaitingScreen onRetry={() => refetch()} />
    case 'authenticated':
      return (
        <Suspense fallback={<SessionSplash />}>
          <AppLayout />
        </Suspense>
      )
  }
}
