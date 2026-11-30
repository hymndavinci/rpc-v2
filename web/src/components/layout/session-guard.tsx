import { Navigate } from 'react-router-dom'

import { useSession } from '@/api/session'
import { AppLayout } from './app-layout'
import {
  SessionErrorScreen,
  SessionSplash,
  WaitingScreen,
} from './session-screens'

/**
 * Gate for every private route: renders the app shell once the session is
 * authenticated, redirects to /login when signed out, and shows dedicated
 * screens while loading, errored, or waiting for accounts.
 */
export function RequireSession() {
  const { data: session, isPending, isError, refetch } = useSession()

  if (isPending) return <SessionSplash />
  if (isError) return <SessionErrorScreen onRetry={() => refetch()} />

  switch (session.status) {
    case 'unauthenticated':
      return <Navigate to="/login" replace />
    case 'waiting':
      return <WaitingScreen onRetry={() => refetch()} />
    case 'authenticated':
      return <AppLayout />
  }
}
