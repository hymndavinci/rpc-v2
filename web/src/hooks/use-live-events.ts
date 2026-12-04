import { useEffect } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { toast } from '@heroui/react'

import {
  ACCOUNTS_OVERVIEW_QUERY_KEY,
  ALERTS_CONFIG_QUERY_KEY,
  normalizeAccountsOverviewList,
  normalizeAlertEvent,
  type AccountsOverviewResponse,
} from '@/api/accounts-alerts'
import { AFK_LOGS_QUERY_KEY } from '@/api/afk'
import {
  LOGS_QUERY_KEY,
  latencyQueryKey,
  type LatencyResponse,
  type LogEntry,
} from '@/api/home'
import {
  liveSummaryQueryKey,
  normalizeLiveSummary,
  type LiveSummary,
} from '@/api/live-summary'
import { asRecord, optionalNumber } from '@/api/normalize'
import {
  normalizeSnipeLogs,
  normalizeSnipeStats,
  sniperQueryKey,
  type SniperResponse,
} from '@/api/sniper'
import {
  USERNAME_WATCH_QUERY_KEY,
  normalizeUsernameWatchSnapshot,
  type UsernameWatchSnapshot,
} from '@/api/username-watch'
import {
  isLiveStreamConnected,
  setLiveStreamState,
  useLiveStreamState,
  type LiveStreamState,
} from './live-stream-store'

export { isLiveStreamConnected, useLiveStreamState, type LiveStreamState }

const MAX_SEEN_ALERT_IDS = 50
const seenAlertIds = new Set<string>()

function rememberAlertId(id: string): boolean {
  if (seenAlertIds.has(id)) return false
  seenAlertIds.add(id)
  if (seenAlertIds.size > MAX_SEEN_ALERT_IDS) {
    const oldest = seenAlertIds.values().next().value
    if (oldest !== undefined) seenAlertIds.delete(oldest)
  }
  return true
}

function parseEventData(event: MessageEvent): unknown {
  if (typeof event.data !== 'string' || event.data.trim() === '') return null
  try {
    return JSON.parse(event.data) as unknown
  } catch {
    return null
  }
}

/**
 * Global Server-Sent Events stream (`/api/events`) that pushes live telemetry,
 * AFK logs, snipe captures, account overview updates, and disconnect alerts
 * directly into the TanStack Query cache. Automatically falls back to polling
 * whenever the SSE connection drops and resumes `'live'` upon reconnect.
 */
export function useLiveEvents(enabled: boolean, activeAccount: number | null) {
  const queryClient = useQueryClient()

  useEffect(() => {
    if (!enabled || typeof EventSource === 'undefined') {
      setLiveStreamState('polling')
      return
    }

    let closed = false
    setLiveStreamState('connecting')
    const source = new EventSource('/api/events', { withCredentials: true })

    const onConnected = () => {
      if (closed) return
      setLiveStreamState('live')
    }

    const onTelemetry = (event: MessageEvent) => {
      if (closed) return
      setLiveStreamState('live')
      const raw = parseEventData(event)
      if (!raw || typeof raw !== 'object') return

      const payload = asRecord(raw)
      const payloadActiveAccount = optionalNumber(payload.activeAccount)
      const matchesActive =
        payloadActiveAccount === null ||
        activeAccount === null ||
        payloadActiveAccount === activeAccount

      if (matchesActive) {
        if (payload.latency && typeof payload.latency === 'object') {
          queryClient.setQueryData<LatencyResponse>(
            latencyQueryKey(activeAccount),
            payload.latency as LatencyResponse,
          )
        }
        if (payload.liveSummary && typeof payload.liveSummary === 'object') {
          queryClient.setQueryData<LiveSummary>(
            liveSummaryQueryKey(activeAccount),
            normalizeLiveSummary(payload.liveSummary),
          )
        }
      }

      if (Array.isArray(payload.accounts)) {
        const accounts = normalizeAccountsOverviewList(payload.accounts)
        queryClient.setQueryData<AccountsOverviewResponse>(
          ACCOUNTS_OVERVIEW_QUERY_KEY,
          (prev) => ({
            success: true,
            activeAccount: payloadActiveAccount ?? prev?.activeAccount ?? activeAccount,
            accounts,
          }),
        )
      }
    }

    const onAfkLogs = (event: MessageEvent) => {
      if (closed) return
      const raw = parseEventData(event)
      if (!Array.isArray(raw)) return
      const logs = raw.filter(
        (entry): entry is LogEntry => entry !== null && typeof entry === 'object',
      )
      queryClient.setQueryData<LogEntry[]>(LOGS_QUERY_KEY, logs)
      queryClient.setQueryData(AFK_LOGS_QUERY_KEY, (prev: unknown) => {
        if (prev && typeof prev === 'object' && 'settings' in prev) {
          return { ...(prev as Record<string, unknown>), logs }
        }
        return prev
      })
    }

    const onSnipe = (event: MessageEvent) => {
      if (closed) return
      const raw = parseEventData(event)
      if (!raw || typeof raw !== 'object') return
      const payload = asRecord(raw)
      const logs = normalizeSnipeLogs(payload.logs)
      const stats = normalizeSnipeStats(payload.stats)

      queryClient.setQueryData<SniperResponse>(sniperQueryKey(activeAccount), (prev) =>
        prev ? { ...prev, logs, stats } : prev,
      )
      queryClient.setQueryData<LiveSummary>(liveSummaryQueryKey(activeAccount), (prev) =>
        prev
          ? {
              ...prev,
              sniper: {
                enabled: prev.sniper?.enabled ?? true,
                total: stats.total,
              },
            }
          : prev,
      )
    }

    const onAccounts = (event: MessageEvent) => {
      if (closed) return
      const raw = parseEventData(event)
      if (!raw) return
      if (Array.isArray(raw)) {
        queryClient.setQueryData<AccountsOverviewResponse>(
          ACCOUNTS_OVERVIEW_QUERY_KEY,
          (prev) => ({
            success: true,
            activeAccount: prev?.activeAccount ?? activeAccount,
            accounts: normalizeAccountsOverviewList(raw),
          }),
        )
        return
      }
      if (typeof raw !== 'object') return
      const payload = asRecord(raw)
      if (!Array.isArray(payload.accounts)) return
      queryClient.setQueryData<AccountsOverviewResponse>(ACCOUNTS_OVERVIEW_QUERY_KEY, {
        success: true,
        activeAccount: optionalNumber(payload.activeAccount) ?? activeAccount,
        accounts: normalizeAccountsOverviewList(payload.accounts),
      })
    }

    const onAlert = (event: MessageEvent) => {
      if (closed) return
      const alertEvent = normalizeAlertEvent(parseEventData(event))
      void queryClient.invalidateQueries({ queryKey: ALERTS_CONFIG_QUERY_KEY })
      if (!alertEvent) return
      if (!rememberAlertId(alertEvent.id)) return

      const kindLower = alertEvent.kind.toLowerCase()
      const description = alertEvent.detail || alertEvent.username
      if (alertEvent.level === 'error' || kindLower.includes('invalid')) {
        toast.danger(alertEvent.title, { description })
      } else if (
        alertEvent.level === 'warn' ||
        kindLower.includes('disconnect') ||
        kindLower.includes('drop')
      ) {
        toast.warning(alertEvent.title, { description })
      }
    }

    const onUsernameWatch = (event: MessageEvent) => {
      if (closed) return
      const raw = parseEventData(event)
      if (!raw || typeof raw !== 'object') return
      const next = normalizeUsernameWatchSnapshot(raw)
      const prev = queryClient.getQueryData<UsernameWatchSnapshot>(USERNAME_WATCH_QUERY_KEY)
      queryClient.setQueryData<UsernameWatchSnapshot>(USERNAME_WATCH_QUERY_KEY, next)
      if (prev && next.available.length > prev.available.length) {
        toast.success('Available username found!', {
          description: next.available[0]?.username,
        })
      }
    }

    const onError = () => {
      if (closed) return
      // Keep EventSource open so the browser retries automatically and switches back to 'live'.
      setLiveStreamState('polling')
    }

    source.addEventListener('connected', onConnected)
    source.addEventListener('telemetry', onTelemetry)
    source.addEventListener('afk-logs', onAfkLogs)
    source.addEventListener('snipe', onSnipe)
    source.addEventListener('accounts', onAccounts)
    source.addEventListener('alert', onAlert)
    source.addEventListener('username-watch', onUsernameWatch)
    source.addEventListener('error', onError)

    return () => {
      closed = true
      source.removeEventListener('connected', onConnected)
      source.removeEventListener('telemetry', onTelemetry)
      source.removeEventListener('afk-logs', onAfkLogs)
      source.removeEventListener('snipe', onSnipe)
      source.removeEventListener('accounts', onAccounts)
      source.removeEventListener('alert', onAlert)
      source.removeEventListener('username-watch', onUsernameWatch)
      source.removeEventListener('error', onError)
      source.close()
      setLiveStreamState('polling')
    }
  }, [enabled, activeAccount, queryClient])
}
