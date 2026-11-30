import { useQuery } from '@tanstack/react-query'

import { api, ApiError } from './client'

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
  if (typeof value === 'string' && value.trim() !== '') return value
  if (value && typeof value === 'object') {
    const username = (value as Record<string, unknown>).username
    if (typeof username === 'string' && username.trim() !== '') return username
  }
  return null
}

function toOptionalString(value: unknown): string | null {
  return typeof value === 'string' && value.trim() !== '' ? value : null
}

function normalizeSession(raw: unknown): SessionState {
  if (!raw || typeof raw !== 'object') return { status: 'unauthenticated' }

  const body = raw as Record<string, unknown>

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
      const record = entry as Record<string, unknown>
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
        avatarUrl: toOptionalString(record.avatarUrl),
        status: toOptionalString(record.status) ?? (ready ? 'online' : 'offline'),
      }
    })
    .filter((entry): entry is SessionAccount => entry !== null)
    .sort((a, b) => a.index - b.index)

  return {
    status: 'authenticated',
    data: {
      username,
      tag: toOptionalString(body.tag),
      discriminator: toOptionalString(body.discriminator),
      avatarUrl: toOptionalString(body.avatarUrl),
      accounts,
      activeAccount:
        typeof body.activeAccount === 'number' ? body.activeAccount : null,
      guildCount: typeof body.guildCount === 'number' ? body.guildCount : null,
      commandCount:
        typeof body.commandCount === 'number' ? body.commandCount : null,
      status: toOptionalString(body.status),
      customStatus: toOptionalString(body.customStatus),
      emoji: toOptionalString(body.emoji),
    },
  }
}

async function fetchSessionState(): Promise<SessionState> {
  try {
    return normalizeSession(await api.get('/api/session'))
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
    queryFn: fetchSessionState,
    retry: false,
    staleTime: 30_000,
    // While the backend is still loading accounts, keep polling so the
    // waiting screen actually opens on its own instead of stalling.
    refetchInterval: (query) =>
      query.state.data?.status === 'waiting' ? 4_000 : false,
  })
}
