import { useState } from 'react'
import { Navigate, useLocation, useNavigate, type Location } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { useForm } from 'react-hook-form'
import {
  EyeIcon,
  EyeOffIcon,
  LoaderCircleIcon,
  MoonIcon,
  SunIcon,
  TriangleAlertIcon,
} from 'lucide-react'
import { toast } from '@heroui/react'

import { api, ApiError } from '@/api/client'
import { SESSION_QUERY_KEY, useSession } from '@/api/session'
import { BrandMark } from '@/components/layout/sidebar-nav'
import { toggleThemeAction, useTheme } from '@/hooks/use-theme'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'

interface LoginValues {
  username: string
  password: string
}

const SAFE_INTERNAL_PATH_RE = /^\/(?!\/)/
const INVALID_CREDENTIALS_HELP =
  'Invalid credentials. Check APP_USER and APP_PASS in your server .env file.'

function resolveRedirectTarget(state: unknown): string {
  if (!state || typeof state !== 'object') return '/'
  const from = (state as { from?: Location | string }).from
  let candidate: string | null = null
  if (typeof from === 'string') {
    candidate = from
  } else if (from && typeof from === 'object' && typeof from.pathname === 'string') {
    candidate = `${from.pathname}${from.search ?? ''}${from.hash ?? ''}`
  }
  if (!candidate || !SAFE_INTERNAL_PATH_RE.test(candidate) || candidate.startsWith('/login')) {
    return '/'
  }
  return candidate
}

const CAPABILITIES = [
  {
    name: 'Rich Presence',
    detail: 'Custom assets, spoof presets, and live Discord preview.',
  },
  {
    name: 'Stream Badge',
    detail: '24/7 Go Live voice streaming with video library and auto-reconnect.',
  },
  {
    name: 'Audio & AFK',
    detail: 'Lavalink playback, queue controls, and AFK mention tracking.',
  },
  {
    name: 'Telemetry',
    detail: 'Gateway latency chart, HTTP uptime monitors, and account switching.',
  },
] as const

export function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()
  const theme = useTheme()
  const { data: session, isPending } = useSession()
  const [serverError, setServerError] = useState<string | null>(null)
  const [rateLimited, setRateLimited] = useState(false)
  const [showPassword, setShowPassword] = useState(false)

  const redirectTo = resolveRedirectTarget(location.state)

  const form = useForm<LoginValues>({
    defaultValues: { username: '', password: '' },
  })

  if (isPending && !session) {
    return (
      <div className="grid min-h-svh place-items-center bg-background px-4">
        <div className="flex flex-col items-center gap-3 rounded-[4px] border border-border bg-card px-6 py-5 shadow-[0_1px_2px_rgba(17,19,21,0.05)]">
          <LoaderCircleIcon
            aria-label="Loading sign in page"
            role="status"
            className="size-5 animate-spin text-muted-foreground"
          />
          <span className="text-xs font-medium text-muted-foreground">
            Checking session…
          </span>
        </div>
      </div>
    )
  }

  if (session?.status === 'authenticated') {
    return <Navigate to={redirectTo} replace />
  }

  const onSubmit = form.handleSubmit(async (values) => {
    setServerError(null)
    setRateLimited(false)
    try {
      await api.post('/api/login', values)
      await queryClient.invalidateQueries({ queryKey: SESSION_QUERY_KEY })
      toast.success('Signed in')
      navigate(redirectTo, { replace: true })
    } catch (error) {
      if (error instanceof ApiError) {
        if (error.status === 429) {
          setRateLimited(true)
          setServerError(
            error.message || 'Too many sign-in attempts. Wait a few minutes before retrying.',
          )
        } else if (error.status === 401 || !error.message) {
          setServerError(INVALID_CREDENTIALS_HELP)
        } else {
          setServerError(error.message)
        }
      } else {
        setServerError('Could not reach the server. Check that the backend is running and try again.')
      }
    }
  })

  return (
    <div className="relative grid min-h-svh bg-background lg:grid-cols-12">
      <div className="fixed top-4 right-4 z-10">
        <Button
          type="button"
          variant="outline"
          size="icon-sm"
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          title={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          onClick={toggleThemeAction}
        >
          {theme === 'dark' ? (
            <SunIcon aria-hidden="true" className="size-4" />
          ) : (
            <MoonIcon aria-hidden="true" className="size-4" />
          )}
        </Button>
      </div>

      {/* Left Overview Panel */}
      <section
        aria-label="bunnyjellycat overview"
        className="hidden flex-col justify-between border-r border-border bg-sidebar p-10 lg:col-span-7 lg:flex xl:p-14"
      >
        <div>
          <BrandMark />
        </div>

        <div className="my-auto max-w-lg space-y-8 py-6">
          <div className="space-y-3">
            <h2 className="text-3xl leading-[1.15] font-bold tracking-tight text-foreground xl:text-4xl">
              Self-hosted Discord presence and automation.
            </h2>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Manage Rich Presence, 24/7 voice streaming, audio playback, and live account
              telemetry from one workspace.
            </p>
          </div>

          <dl className="divide-y divide-border border-y border-border">
            {CAPABILITIES.map((item) => (
              <div
                key={item.name}
                className="grid grid-cols-1 gap-1 py-3 sm:grid-cols-[9rem_1fr] sm:items-baseline sm:gap-4"
              >
                <dt className="text-xs font-semibold text-foreground">{item.name}</dt>
                <dd className="text-xs leading-relaxed text-muted-foreground">{item.detail}</dd>
              </div>
            ))}
          </dl>
        </div>

        <p className="text-xs text-muted-foreground">bunnyjellycat Control Panel</p>
      </section>

      {/* Right Sign-In Panel */}
      <main className="flex flex-col items-center justify-center bg-background px-4 pt-16 pb-10 sm:px-8 sm:py-10 lg:col-span-5 lg:px-10">
        <div className="w-full max-w-[380px]">
          <div className="mb-5 flex items-center justify-center lg:hidden">
            <BrandMark />
          </div>

          <Card className="p-6 sm:p-7">
            <h1 className="text-xl font-bold tracking-tight text-foreground">
              Sign in to bunnyjellycat
            </h1>
            <p className="mt-1 mb-5 text-xs text-muted-foreground">
              Enter your dashboard credentials to continue.
            </p>

            {serverError && (
              <Alert variant="destructive" className="mb-5" role="alert">
                <TriangleAlertIcon aria-hidden="true" />
                <AlertTitle>
                  {rateLimited ? 'Too many attempts' : 'Sign in failed'}
                </AlertTitle>
                <AlertDescription>{serverError}</AlertDescription>
              </Alert>
            )}

            <Form {...form}>
              <form onSubmit={onSubmit} noValidate>
                <fieldset disabled={form.formState.isSubmitting} className="space-y-4">
                  <FormField
                    control={form.control}
                    name="username"
                    rules={{ required: 'Username is required' }}
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-medium text-foreground">
                          Username
                        </FormLabel>
                        <FormControl>
                          <Input
                            placeholder="Enter username"
                            autoComplete="username"
                            autoFocus
                            className="h-10 px-3 text-sm"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="password"
                    rules={{ required: 'Password is required' }}
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-xs font-medium text-foreground">
                          Password
                        </FormLabel>
                        <div className="relative">
                          <FormControl>
                            <Input
                              type={showPassword ? 'text' : 'password'}
                              placeholder="Enter password"
                              autoComplete="current-password"
                              className="h-10 pr-10 pl-3 text-sm"
                              {...field}
                            />
                          </FormControl>
                          <button
                            type="button"
                            onClick={() => setShowPassword((prev) => !prev)}
                            aria-label={showPassword ? 'Hide password' : 'Show password'}
                            className="absolute inset-y-0 right-0 flex items-center rounded-r-[3px] px-3 text-muted-foreground transition-colors duration-150 hover:text-foreground focus-visible:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                          >
                            {showPassword ? (
                              <EyeOffIcon aria-hidden="true" className="size-4" />
                            ) : (
                              <EyeIcon aria-hidden="true" className="size-4" />
                            )}
                          </button>
                        </div>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <Button type="submit" className="mt-2 h-10 w-full">
                    {form.formState.isSubmitting && (
                      <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
                    )}
                    {form.formState.isSubmitting ? 'Signing in…' : 'Sign in'}
                  </Button>
                </fieldset>
              </form>
            </Form>
          </Card>
        </div>
      </main>
    </div>
  )
}
