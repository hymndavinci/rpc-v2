import { Suspense, lazy } from 'react'
import type { ReactNode } from 'react'
import { RouterProvider, createBrowserRouter } from 'react-router-dom'

import { PageErrorBoundary } from '@/components/layout/page-error-boundary'
import { RequireSession } from '@/components/layout/session-guard'
import { Skeleton } from '@/components/ui/skeleton'

function PageFallback() {
  return (
    <div
      className="flex min-h-dvh w-full items-start justify-center p-6"
      aria-busy="true"
      aria-label="Loading page"
    >
      <div className="w-full max-w-6xl space-y-6">
        <div className="space-y-2">
          <Skeleton className="h-3 w-20" />
          <Skeleton className="h-8 w-64" />
        </div>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {Array.from({ length: 5 }).map((_, index) => (
            <Skeleton key={index} className="h-24 w-full" />
          ))}
        </div>
        <Skeleton className="h-72 w-full" />
      </div>
    </div>
  )
}

function Page({ children }: { children: ReactNode }) {
  return <Suspense fallback={<PageFallback />}>{children}</Suspense>
}

const LoginPage = lazy(() =>
  import('@/routes/login-page').then((m) => ({ default: m.LoginPage })),
)
const HomePage = lazy(() =>
  import('@/routes/home-page').then((m) => ({ default: m.HomePage })),
)
const CommandsHubPage = lazy(() =>
  import('@/routes/commands-hub-page').then((m) => ({
    default: m.CommandsHubPage,
  })),
)
const NotFoundPage = lazy(() =>
  import('@/routes/not-found-page').then((m) => ({ default: m.NotFoundPage })),
)
const ReactionPage = lazy(() =>
  import('@/routes/reaction-page').then((m) => ({ default: m.ReactionPage })),
)
const MirrorPage = lazy(() =>
  import('@/routes/mirror-page').then((m) => ({ default: m.MirrorPage })),
)
const AllowedUsersPage = lazy(() =>
  import('@/routes/allowed-users-page').then((m) => ({
    default: m.AllowedUsersPage,
  })),
)
const ClipboardPage = lazy(() =>
  import('@/routes/clipboard-page').then((m) => ({
    default: m.ClipboardPage,
  })),
)
const MusicPage = lazy(() =>
  import('@/routes/music-page').then((m) => ({ default: m.MusicPage })),
)
const WorkerPage = lazy(() =>
  import('@/routes/worker-page').then((m) => ({ default: m.WorkerPage })),
)
const OpsPage = lazy(() =>
  import('@/routes/ops-page').then((m) => ({ default: m.OpsPage })),
)
const RpcPage = lazy(() =>
  import('@/routes/rpc-page').then((m) => ({ default: m.RpcPage })),
)
const AutoMsgPage = lazy(() =>
  import('@/routes/auto-msg-page').then((m) => ({ default: m.AutoMsgPage })),
)
const TimedMsgPage = lazy(() =>
  import('@/routes/timed-msg-page').then((m) => ({
    default: m.TimedMsgPage,
  })),
)
const WelcomerPage = lazy(() =>
  import('@/routes/welcomer-page').then((m) => ({
    default: m.WelcomerPage,
  })),
)
const RecorderPage = lazy(() =>
  import('@/routes/recorder-page').then((m) => ({
    default: m.RecorderPage,
  })),
)
const AiPage = lazy(() =>
  import('@/routes/ai-page').then((m) => ({ default: m.AiPage })),
)
const AfkPage = lazy(() =>
  import('@/routes/afk-page').then((m) => ({ default: m.AfkPage })),
)
const QuestPage = lazy(() =>
  import('@/routes/quest-page').then((m) => ({ default: m.QuestPage })),
)
const StreamPage = lazy(() =>
  import('@/routes/stream-page').then((m) => ({ default: m.StreamPage })),
)
const ServerClonerPage = lazy(() =>
  import('@/routes/server-cloner-page').then((m) => ({
    default: m.ServerClonerPage,
  })),
)
const FarmingPage = lazy(() =>
  import('@/routes/farming-page').then((m) => ({
    default: m.FarmingPage,
  })),
)
const SniperPage = lazy(() =>
  import('@/routes/sniper-page').then((m) => ({
    default: m.SniperPage,
  })),
)
const UsernameWatchPage = lazy(() =>
  import('@/routes/username-watch-page').then((m) => ({
    default: m.UsernameWatchPage,
  })),
)


const router = createBrowserRouter([
  {
    path: '/login',
    element: (
      <PageErrorBoundary>
        <Page>
          <LoginPage />
        </Page>
      </PageErrorBoundary>
    ),
  },
  {
    path: '/',
    element: (
      <PageErrorBoundary>
        <RequireSession />
      </PageErrorBoundary>
    ),
    children: [
      { index: true, element: <Page><HomePage /></Page> },
      { path: 'commands', element: <Page><CommandsHubPage /></Page> },
      { path: 'commands/rpc', element: <Page><RpcPage /></Page> },
      { path: 'commands/reaction', element: <Page><ReactionPage /></Page> },
      { path: 'commands/mirror', element: <Page><MirrorPage /></Page> },
      { path: 'commands/clipboard', element: <Page><ClipboardPage /></Page> },
      { path: 'commands/allowed', element: <Page><AllowedUsersPage /></Page> },
      { path: 'commands/auto-msg', element: <Page><AutoMsgPage /></Page> },
      { path: 'commands/timed-msg', element: <Page><TimedMsgPage /></Page> },
      { path: 'commands/welcomer', element: <Page><WelcomerPage /></Page> },
      { path: 'commands/recorder', element: <Page><RecorderPage /></Page> },
      { path: 'ai', element: <Page><AiPage /></Page> },
      { path: 'afk', element: <Page><AfkPage /></Page> },
      { path: 'sniper', element: <Page><SniperPage /></Page> },
      { path: 'music', element: <Page><MusicPage /></Page> },
      { path: 'quest', element: <Page><QuestPage /></Page> },
      { path: 'stream', element: <Page><StreamPage /></Page> },
      { path: 'farming', element: <Page><FarmingPage /></Page> },
      { path: 'usernames', element: <Page><UsernameWatchPage /></Page> },
      { path: 'server-cloner', element: <Page><ServerClonerPage /></Page> },
      { path: 'worker', element: <Page><WorkerPage /></Page> },
      { path: 'ops', element: <Page><OpsPage /></Page> },
      { path: '*', element: <Page><NotFoundPage /></Page> },
    ],
  },
])

export function AppRouter() {
  return <RouterProvider router={router} />
}
