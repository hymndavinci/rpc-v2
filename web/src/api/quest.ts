import { useQuery } from '@tanstack/react-query'

import { api, createQueryRetry } from './client'

/**
 * Legacy paths on purpose: the quest router registers these without the
 * `/api` prefix and the dashboard must keep calling them verbatim.
 */
const START_ALL_PATH = '/quest/start-all'
const STOP_ALL_PATH = '/quest/stop-all'
const CLEAR_LOGS_PATH = '/quest/clear-logs'

/** Per-active-account endpoints (no body required). */
const START_ACCOUNT_PATH = '/api/quest/start'
const STOP_ACCOUNT_PATH = '/api/quest/stop'

export function questQueryKey(accountIndex: number | null) {
  return ['quests', accountIndex] as const
}

const POLL_ACTIVE_MS = 3_000
const POLL_HIDDEN_MS = 8_000

export type QuestCardStatus = 'active' | 'completed' | 'failed' | 'unknown'

export interface QuestProgress {
  current: number
  target: number
  percent: number
}

export interface QuestCard {
  id: string
  name: string
  reward?: string
  status: QuestCardStatus
  progress?: QuestProgress
}

export interface QuestStatusData {
  isRunning: boolean
  quests: QuestCard[]
  logs: string[]
  /** Present when the backend reports an account/token identity. */
  accountId?: string
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : undefined
}

function asStringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string')
    : []
}

function toCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function normalizeStatus(rawStatus: unknown, completed?: boolean): QuestCardStatus {
  if (typeof rawStatus === 'string') {
    const status = rawStatus.toLowerCase()
    if (status === 'active' || status === 'running' || status === 'in_progress') return 'active'
    if (status === 'completed' || status === 'done' || status === 'claimed') return 'completed'
    if (status === 'failed' || status === 'error') return 'failed'
  }
  if (completed === true) return 'completed'
  return 'unknown'
}

function normalizeQuest(item: unknown, index: number): QuestCard | null {
  const body = asRecord(item)
  const config = asRecord(body.config)
  const messages = asRecord(config.messages)
  const application = asRecord(config.application)

  const id = asString(body.id) ?? asString(body.questId) ?? `quest-${index}`
  const name =
    asString(messages.quest_name) ??
    asString(application.name) ??
    asString(body.name) ??
    asString(body.title) ??
    id

  // Progress may arrive as `{current,target}` or a Discord-like
  // `user_status.progress[task].value` map; read both defensively.
  const progressRecord = asRecord(body.progress)
  let current = toCount(progressRecord.current) ?? toCount(body.currentValue)
  let target = toCount(progressRecord.target) ?? toCount(body.targetValue)
  let percent = toCount(progressRecord.percent)

  if (current === undefined || target === undefined) {
    const userStatus = asRecord(asRecord(body.userStatus ?? body.user_status).progress)
    for (const task of Object.values(userStatus)) {
      const record = asRecord(task)
      const value = toCount(record.value)
      const goal = toCount(record.target)
      if (value !== undefined && goal !== undefined && goal > 0) {
        current = value
        target = goal
        break
      }
    }
  }

  if (percent === undefined && current !== undefined && target !== undefined && target > 0) {
    percent = Math.min(100, Math.round((current / target) * 100))
  }

  return {
    id,
    name,
    reward:
      asString(body.rewardName) ??
      asString(asRecord(body.reward).name) ??
      asString(body.reward),
    status: normalizeStatus(body.status, body.completed === true),
    progress:
      percent !== undefined || (current !== undefined && target !== undefined)
        ? { current: current ?? 0, target: target ?? 0, percent: percent ?? 0 }
        : undefined,
  }
}

/**
 * GET /api/quests currently returns `{ logs, isRunning }`. Quest detail cards
 * are parsed defensively so richer payloads render automatically when the
 * backend starts exposing them.
 */
function normalizeQuestStatus(raw: unknown): QuestStatusData {
  const body = asRecord(raw)
  const questsSource = Array.isArray(body.quests)
    ? body.quests
    : Array.isArray(body.activeQuests)
      ? body.activeQuests
      : []
  return {
    isRunning: body.isRunning === true,
    quests: questsSource
      .map(normalizeQuest)
      .filter((quest): quest is QuestCard => quest !== null),
    logs: asStringList(body.logs),
    accountId: asString(body.accountId ?? body.account_id ?? body.token),
  }
}

export async function fetchQuestStatus(): Promise<QuestStatusData> {
  return normalizeQuestStatus(await api.get('/api/quests'))
}

/**
 * Fast heartbeat while visible, slowed while hidden — mirrors the legacy
 * dashboard cadence without ever fully stopping.
 */
export function useQuestStatus(pollHidden: boolean, accountIndex: number | null) {
  return useQuery({
    queryKey: questQueryKey(accountIndex),
    queryFn: fetchQuestStatus,
    refetchInterval: pollHidden ? POLL_HIDDEN_MS : POLL_ACTIVE_MS,
    refetchIntervalInBackground: true,
    retry: createQueryRetry(1),
  })
}

export function startAllQuests() {
  return api.post(START_ALL_PATH)
}

export function stopAllQuests() {
  return api.post(STOP_ALL_PATH)
}

export function clearQuestLogs() {
  return api.post(CLEAR_LOGS_PATH)
}

export function startAccountQuests() {
  return api.post(START_ACCOUNT_PATH)
}

export function stopAccountQuests() {
  return api.post(STOP_ACCOUNT_PATH)
}
