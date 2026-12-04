import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useLiveStreamState } from '@/hooks/live-stream-store'
import { api, queryRetry, type ApiRequestOptions } from './client'
import {
  asBoolean,
  asNonEmptyStringList,
  asNumber,
  asRecord,
  asString,
  optionalNumber,
  optionalString,
} from './normalize'

export const USERNAME_WATCH_QUERY_KEY = ['username-watch'] as const

export type WatchStatus =
  | 'idle'
  | 'running'
  | 'paused'
  | 'completed'
  | 'paused_captcha'
  | 'paused_error'

export type CheckOutcome = '' | 'available' | 'taken' | 'rate_limited' | 'captcha' | 'error'

export type GeneratorCharset = 'letters' | 'alnum' | 'pronounceable'
export type GeneratorMode = 'replace' | 'append'
export type ClearTarget = 'queue' | 'available' | 'all'

export interface AvailableUsernameEntry {
  username: string
  foundAt: number
  accountIndex: number | null
}

export interface RecentUsernameCheck {
  username: string
  result: CheckOutcome
  at: number
}

export interface UsernameWatchSnapshot {
  running: boolean
  delayMs: number
  notifyWebhook: boolean
  cooldownEvery: number
  cooldownMinutes: number
  cooldownUntil: number
  checksSinceCooldown: number
  cursor: number
  totalQueued: number
  remaining: number
  checkedCount: number
  takenCount: number
  availableCount: number
  errorCount: number
  rateLimitHits: number
  lastStatus: WatchStatus
  lastMessage: string
  lastCheckedName: string
  lastCheckedResult: CheckOutcome
  lastCheckedAt: number
  rateLimitUntil: number
  etaSeconds: number
  queuePreview: string[]
  available: AvailableUsernameEntry[]
  recentChecks: RecentUsernameCheck[]
}

export interface GenerateUsernamesInput {
  count: number
  length: number
  charset: GeneratorCharset
  mode: GeneratorMode
}

export interface GenerateUsernamesResult {
  generated: number
  snapshot: UsernameWatchSnapshot
}

export interface AddManualUsernamesResult {
  added: number
  invalid: number
  snapshot: UsernameWatchSnapshot
}

export interface CheckSingleUsernameResult {
  outcome: CheckOutcome
  username: string
  message?: string
  snapshot: UsernameWatchSnapshot
}

export interface UsernameWatchConfigPatch {
  delayMs?: number
  notifyWebhook?: boolean
  cooldownEvery?: number
  cooldownMinutes?: number
}

const VALID_WATCH_STATUSES = new Set<WatchStatus>([
  'idle',
  'running',
  'paused',
  'completed',
  'paused_captcha',
  'paused_error',
])

const VALID_CHECK_OUTCOMES = new Set<CheckOutcome>([
  '',
  'available',
  'taken',
  'rate_limited',
  'captcha',
  'error',
])

function normalizeWatchStatus(raw: unknown): WatchStatus {
  const value = asString(raw, 'idle') as WatchStatus
  return VALID_WATCH_STATUSES.has(value) ? value : 'idle'
}

function normalizeCheckOutcome(raw: unknown): CheckOutcome {
  const value = asString(raw, '') as CheckOutcome
  return VALID_CHECK_OUTCOMES.has(value) ? value : ''
}

function normalizeAvailableEntry(raw: unknown): AvailableUsernameEntry | null {
  if (!raw || typeof raw !== 'object') return null
  const r = asRecord(raw)
  const username = optionalString(r.username)
  if (!username) return null
  return {
    username,
    foundAt: Math.max(0, asNumber(r.foundAt, 0)),
    accountIndex: optionalNumber(r.accountIndex),
  }
}

function normalizeRecentCheck(raw: unknown): RecentUsernameCheck | null {
  if (!raw || typeof raw !== 'object') return null
  const r = asRecord(raw)
  const username = optionalString(r.username)
  if (!username) return null
  return {
    username,
    result: normalizeCheckOutcome(r.result),
    at: Math.max(0, asNumber(r.at, 0)),
  }
}

export function normalizeUsernameWatchSnapshot(raw: unknown): UsernameWatchSnapshot {
  const r = asRecord(raw)
  const available = Array.isArray(r.available)
    ? r.available
        .map((entry) => normalizeAvailableEntry(entry))
        .filter((entry): entry is AvailableUsernameEntry => entry !== null)
    : []

  const recentChecks = Array.isArray(r.recentChecks)
    ? r.recentChecks
        .map((entry) => normalizeRecentCheck(entry))
        .filter((entry): entry is RecentUsernameCheck => entry !== null)
    : []

  const delayMsRaw = Math.round(asNumber(r.delayMs, 3000))
  const cooldownEveryRaw = Math.floor(asNumber(r.cooldownEvery, 50))
  const cooldownMinutesRaw = Math.floor(asNumber(r.cooldownMinutes, 5))

  return {
    running: asBoolean(r.running, false),
    delayMs: Math.min(60_000, Math.max(1500, delayMsRaw)),
    notifyWebhook: asBoolean(r.notifyWebhook, false),
    cooldownEvery: Math.min(5000, Math.max(0, cooldownEveryRaw)),
    cooldownMinutes: Math.min(120, Math.max(1, cooldownMinutesRaw)),
    cooldownUntil: Math.max(0, asNumber(r.cooldownUntil, 0)),
    checksSinceCooldown: Math.max(0, Math.floor(asNumber(r.checksSinceCooldown, 0))),
    cursor: Math.max(0, Math.floor(asNumber(r.cursor, 0))),
    totalQueued: Math.max(0, Math.floor(asNumber(r.totalQueued, 0))),
    remaining: Math.max(0, Math.floor(asNumber(r.remaining, 0))),
    checkedCount: Math.max(0, Math.floor(asNumber(r.checkedCount, 0))),
    takenCount: Math.max(0, Math.floor(asNumber(r.takenCount, 0))),
    availableCount: Math.max(0, Math.floor(asNumber(r.availableCount, available.length))),
    errorCount: Math.max(0, Math.floor(asNumber(r.errorCount, 0))),
    rateLimitHits: Math.max(0, Math.floor(asNumber(r.rateLimitHits, 0))),
    lastStatus: normalizeWatchStatus(r.lastStatus),
    lastMessage: asString(r.lastMessage, ''),
    lastCheckedName: asString(r.lastCheckedName, ''),
    lastCheckedResult: normalizeCheckOutcome(r.lastCheckedResult),
    lastCheckedAt: Math.max(0, asNumber(r.lastCheckedAt, 0)),
    rateLimitUntil: Math.max(0, asNumber(r.rateLimitUntil, 0)),
    etaSeconds: Math.max(0, Math.floor(asNumber(r.etaSeconds, 0))),
    queuePreview: asNonEmptyStringList(r.queuePreview),
    available,
    recentChecks,
  }
}

async function fetchUsernameWatch(options?: ApiRequestOptions): Promise<UsernameWatchSnapshot> {
  const raw = await api.get<unknown>('/api/username-watch', { signal: options?.signal })
  return normalizeUsernameWatchSnapshot(raw)
}

export function useUsernameWatch() {
  const live = useLiveStreamState() === 'live'
  return useQuery({
    queryKey: USERNAME_WATCH_QUERY_KEY,
    queryFn: ({ signal }) => fetchUsernameWatch({ signal }),
    refetchInterval: live ? false : 5_000,
    retry: queryRetry,
  })
}

export function useGenerateUsernames() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: GenerateUsernamesInput): Promise<GenerateUsernamesResult> => {
      const raw = await api.post<unknown>('/api/username-watch/generate', input)
      const r = asRecord(raw)
      return {
        generated: Math.max(0, Math.floor(asNumber(r.generated, 0))),
        snapshot: normalizeUsernameWatchSnapshot(raw),
      }
    },
    onSuccess: ({ snapshot }) => {
      queryClient.setQueryData<UsernameWatchSnapshot>(USERNAME_WATCH_QUERY_KEY, snapshot)
    },
  })
}

export function useAddManualUsernames() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: { usernames: string }): Promise<AddManualUsernamesResult> => {
      const raw = await api.post<unknown>('/api/username-watch/add', input)
      const r = asRecord(raw)
      return {
        added: Math.max(0, Math.floor(asNumber(r.added, 0))),
        invalid: Math.max(0, Math.floor(asNumber(r.invalid, 0))),
        snapshot: normalizeUsernameWatchSnapshot(raw),
      }
    },
    onSuccess: ({ snapshot }) => {
      queryClient.setQueryData<UsernameWatchSnapshot>(USERNAME_WATCH_QUERY_KEY, snapshot)
    },
  })
}

export function useCheckSingleUsername() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: { username: string }): Promise<CheckSingleUsernameResult> => {
      const raw = await api.post<unknown>('/api/username-watch/check-one', input)
      const r = asRecord(raw)
      return {
        outcome: normalizeCheckOutcome(r.outcome),
        username: asString(r.username, input.username.trim().toLowerCase()),
        message: optionalString(r.message) ?? undefined,
        snapshot: normalizeUsernameWatchSnapshot(raw),
      }
    },
    onSuccess: ({ snapshot }) => {
      queryClient.setQueryData<UsernameWatchSnapshot>(USERNAME_WATCH_QUERY_KEY, snapshot)
    },
  })
}

export function useSaveUsernameWatchConfig() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (patch: UsernameWatchConfigPatch): Promise<UsernameWatchSnapshot> => {
      const raw = await api.post<unknown>('/api/username-watch/config', patch)
      return normalizeUsernameWatchSnapshot(raw)
    },
    onSuccess: (snapshot) => {
      queryClient.setQueryData<UsernameWatchSnapshot>(USERNAME_WATCH_QUERY_KEY, snapshot)
    },
  })
}

export function useStartUsernameWatch() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (): Promise<UsernameWatchSnapshot> => {
      const raw = await api.post<unknown>('/api/username-watch/start')
      return normalizeUsernameWatchSnapshot(raw)
    },
    onSuccess: (snapshot) => {
      queryClient.setQueryData<UsernameWatchSnapshot>(USERNAME_WATCH_QUERY_KEY, snapshot)
    },
  })
}

export function useStopUsernameWatch() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (): Promise<UsernameWatchSnapshot> => {
      const raw = await api.post<unknown>('/api/username-watch/stop')
      return normalizeUsernameWatchSnapshot(raw)
    },
    onSuccess: (snapshot) => {
      queryClient.setQueryData<UsernameWatchSnapshot>(USERNAME_WATCH_QUERY_KEY, snapshot)
    },
  })
}

export function useClearUsernameWatch() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: { target: ClearTarget }): Promise<UsernameWatchSnapshot> => {
      const raw = await api.post<unknown>('/api/username-watch/clear', input)
      return normalizeUsernameWatchSnapshot(raw)
    },
    onSuccess: (snapshot) => {
      queryClient.setQueryData<UsernameWatchSnapshot>(USERNAME_WATCH_QUERY_KEY, snapshot)
    },
  })
}
