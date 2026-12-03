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
import { toggleThemeAction, useTheme } from '@/hooks/use-theme'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
} from '@/components/ui/card'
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
      <div className="grid min-h-svh place-items-center">
        <div
          className="size-8 animate-spin rounded-full border-2 border-default-foreground/30 border-t-foreground"
          role="status"
          aria-label="Loading sign in page"
        />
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
            error.message || 'Too many attempts. Try again in a few minutes.',
          )
        } else {
          setServerError(error.message || 'Sign in failed.')
        }
      } else {
        setServerError('Could not reach the server. Please try again.')
      }
    }
  })

  return (
    <main className="relative flex min-h-svh flex-col items-center justify-center px-4">
      <div className="fixed top-4 right-4">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
          onClick={toggleThemeAction}
        >
          {theme === 'dark' ? (
            <SunIcon aria-hidden="true" className="size-4" />
          ) : (
            <MoonIcon aria-hidden="true" className="size-4" />
          )}
        </Button>
      </div>

      <Card className="w-full max-w-sm">
        <CardHeader className="items-center text-center">
          <div className="mb-2 flex size-12 items-center justify-center rounded-xl bg-primary text-primary-foreground">
            <span className="text-2xl font-bold">H+</span>
          </div>
          <h1 className="font-heading text-xl leading-snug font-semibold">
            Hymn+ Dashboard
          </h1>
          <CardDescription>
            Sign in with your dashboard credentials.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {serverError && (
            <Alert variant="destructive" className="mb-4" role="alert">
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
                      <FormLabel>Username</FormLabel>
                      <FormControl>
                        <Input
                          placeholder="Username"
                          autoComplete="username"
                          autoFocus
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
                      <FormLabel>Password</FormLabel>
                      <div className="relative">
                        <FormControl>
                          <Input
                            type={showPassword ? 'text' : 'password'}
                            placeholder="Enter password"
                            autoComplete="current-password"
                            className="pr-9"
                            {...field}
                          />
                        </FormControl>
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute inset-y-0 right-0 flex items-center px-2.5 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-none focus-visible:text-foreground"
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
                <Button type="submit" className="w-full">
                  {form.formState.isSubmitting && (
                    <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
                  )}
                  {form.formState.isSubmitting ? 'Signing in\u2026' : 'Sign in'}
                </Button>
              </fieldset>
            </form>
          </Form>

          {rateLimited && (
            <p className="mt-3 text-center text-xs text-muted-foreground">
              For security, sign-in is temporarily blocked. Wait a few minutes
              before retrying.
            </p>
          )}
        </CardContent>
        <CardFooter className="justify-center">
          <p className="text-xs text-muted-foreground">Selfbot Control Panel</p>
        </CardFooter>
      </Card>
    </main>
  )
}
