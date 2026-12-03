import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from 'react-router-dom'

import { friendlyErrorMessage } from '@/lib/errors'
import { api, ApiError, type ApiRequestOptions } from './client'
import { asRecord, optionalNumber, optionalString } from './normalize'

export const SESSION_QUERY_KEY = ['session'] as const

export interface SessionAccount {
  /** Real clients[] index — matches TOKEN_<index + 1>, may have gaps when an account fails to connect. */
  index: number
  username: string
  ready: boolean
  isMain: boolean
  avatarUrl: string | null
  status: string
}

export interface SessionData {
  username: string
  tag: string | null
  discriminator: string | null
  avatarUrl: string | null
  accounts: SessionAccount[]
  activeAccount: number | null
  guildCount: number | null
  commandCount: number | null
  status: string | null
  customStatus: string | null
  emoji: string | null
}

export type SessionState =
  | { status: 'authenticated'; data: SessionData }
  | { status: 'waiting' }
  | { status: 'unauthenticated' }

function toUsername(value: unknown): string | null {
  const direct = optionalString(value)
  if (direct) return direct
  if (value && typeof value === 'object') {
    return optionalString(asRecord(value).username)
  }
  return null
}

function normalizeSession(raw: unknown): SessionState {
  if (!raw || typeof raw !== 'object') return { status: 'unauthenticated' }

  const body = asRecord(raw)

  if (body.waiting === true) return { status: 'waiting' }

  const username = toUsername(body.username)
  if (!username) return { status: 'unauthenticated' }

  const accountsRaw = Array.isArray(body.accounts) ? body.accounts : []
  const accounts = accountsRaw
    .map((entry, position): SessionAccount | null => {
      if (typeof entry === 'string') {
        return {
          index: position,
          username: entry,
          ready: true,
          isMain: position === 0,
          avatarUrl: null,
          status: 'online',
        }
      }
      if (!entry || typeof entry !== 'object') return null
      const record = asRecord(entry)
      const name = toUsername(record.username ?? record.name)
      if (!name) return null
      const idx =
        typeof record.index === 'number'
          ? record.index
          : Number.parseInt(String(record.index ?? ''), 10)
      const resolvedIndex = Number.isFinite(idx) ? idx : position
      const ready = typeof record.ready === 'boolean' ? record.ready : true
      return {
        index: resolvedIndex,
        username: name,
        ready,
        isMain: typeof record.isMain === 'boolean' ? record.isMain : resolvedIndex === 0,
        avatarUrl: optionalString(record.avatarUrl),
        status: optionalString(record.status) ?? (ready ? 'online' : 'offline'),
      }
    })
    .filter((entry): entry is SessionAccount => entry !== null)
    .sort((a, b) => a.index - b.index)

  return {
    status: 'authenticated',
    data: {
      username,
      tag: optionalString(body.tag),
      discriminator: optionalString(body.discriminator),
      avatarUrl: optionalString(body.avatarUrl),
      accounts,
      activeAccount: optionalNumber(body.activeAccount),
      guildCount: optionalNumber(body.guildCount),
      commandCount: optionalNumber(body.commandCount),
      status: optionalString(body.status),
      customStatus: optionalString(body.customStatus),
      emoji: optionalString(body.emoji),
    },
  }
}

async function fetchSessionState(options?: ApiRequestOptions): Promise<SessionState> {
  try {
    return normalizeSession(await api.get('/api/session', { signal: options?.signal }))
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) {
      return { status: 'unauthenticated' }
    }
    throw error
  }
}

export function useSession() {
  return useQuery({
    queryKey: SESSION_QUERY_KEY,
    queryFn: ({ signal }) => fetchSessionState({ signal }),
    retry: false,
    staleTime: 30_000,
    // While the backend is still loading accounts, keep polling so the
    // waiting screen actually opens on its own instead of stalling.
    refetchInterval: (query) =>
      query.state.data?.status === 'waiting' ? 4_000 : false,
  })
}

function showLazyToast(kind: 'success' | 'danger', message: string) {
  void import('@heroui/react').then(({ toast }) => {
    toast[kind](message)
  })
}

export function useSwitchAccount() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (index: number) => api.post('/switch-account', { index }),
    onSuccess: async (_data, index) => {
      const current = queryClient.getQueryData<SessionState>(SESSION_QUERY_KEY)
      const label =
        current?.status === 'authenticated'
          ? (current.data.accounts.find((account) => account.index === index)?.username ??
            `token ${index + 1}`)
          : `token ${index + 1}`

      await queryClient.cancelQueries()
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'session' })
      await queryClient.refetchQueries({ queryKey: SESSION_QUERY_KEY })
      await queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'session' })
      showLazyToast('success', `Switched to ${label}`)
    },
    onError: (error: Error) => {
      showLazyToast('danger', friendlyErrorMessage(error, 'Failed to switch account'))
    },
  })
}

export function useLogout() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: () => api.post('/api/logout'),
    onSettled: () => {
      queryClient.setQueryData<SessionState>(SESSION_QUERY_KEY, { status: 'unauthenticated' })
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'session' })
      navigate('/login', { replace: true })
    },
    onError: (error: Error) => {
      showLazyToast('danger', friendlyErrorMessage(error, 'Logout failed'))
    },
  })
}
