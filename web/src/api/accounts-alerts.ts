import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'

import { useLiveStreamState } from '@/hooks/live-stream-store'
import { api, queryRetry, type ApiRequestOptions } from './client'
import { asBoolean, asNumber, asRecord, asString, optionalNumber, optionalString } from './normalize'

export const ACCOUNTS_OVERVIEW_QUERY_KEY = ['accounts-overview'] as const
export const ALERTS_CONFIG_QUERY_KEY = ['alerts-config'] as const

export interface AccountModulesStatus {
  rpc: boolean
  stream: boolean
  music: boolean
  afk: boolean
  quest: boolean
  fisher: boolean
  owo: boolean
  sniper: boolean
}

export interface AccountOverviewItem {
  index: number
  number: number
  username: string
  tag: string | null
  avatarUrl: string | null
  ready: boolean
  connected: boolean
  ping: number
  uptime: number
  guilds: number
  status: string
  device: string
  isMain: boolean
  isActive: boolean
  modules: AccountModulesStatus
}

export interface AccountsOverviewResponse {
  success: true
  activeAccount: number | null
  accounts: AccountOverviewItem[]
}

export interface AlertEvent {
  id: string
  ts: number
  level: 'info' | 'warn' | 'error'
  kind: string
  accountIndex: number | null
  username: string
  title: string
  detail: string
}

export interface AlertConfig {
  enabled: boolean
  hasCustomWebhook: boolean
  webhookPreview: string
  hasDefaultWebhook: boolean
  useDefaultWebhook: boolean
  notifyDisconnect: boolean
  notifyReconnect: boolean
  notifyStreamDrop: boolean
  cooldownSec: number
  recentAlerts: AlertEvent[]
}

export interface SaveAlertConfigInput {
  enabled: boolean
  webhookUrl?: string
  useDefaultWebhook: boolean
  notifyDisconnect: boolean
  notifyReconnect: boolean
  notifyStreamDrop: boolean
  cooldownSec: number
}

interface AlertConfigResponse {
  success: true
  config: AlertConfig
}

export interface AlertTestResponse {
  success: true
  delivered: boolean
  message: string
  config: AlertConfig
}

function normalizeModules(raw: unknown): AccountModulesStatus {
  const m = asRecord(raw)
  return {
    rpc: m.rpc === true,
    stream: m.stream === true,
    music: m.music === true,
    afk: m.afk === true,
    quest: m.quest === true,
    fisher: m.fisher === true,
    owo: m.owo === true,
    sniper: m.sniper === true,
  }
}

function normalizeAccountOverviewItem(raw: unknown, position: number): AccountOverviewItem | null {
  if (!raw || typeof raw !== 'object') return null
  const r = asRecord(raw)
  const index = optionalNumber(r.index) ?? position
  const number = optionalNumber(r.number) ?? index + 1
  const ready = asBoolean(r.ready, false)
  return {
    index,
    number,
    username: asString(r.username, `Account ${number}`),
    tag: optionalString(r.tag),
    avatarUrl: optionalString(r.avatarUrl),
    ready,
    connected: asBoolean(r.connected, ready),
    ping: asNumber(r.ping, -1),
    uptime: Math.max(0, asNumber(r.uptime, 0)),
    guilds: Math.max(0, asNumber(r.guilds, 0)),
    status: asString(r.status, ready ? 'online' : 'offline'),
    device: asString(r.device, 'desktop'),
    isMain: asBoolean(r.isMain, index === 0),
    isActive: asBoolean(r.isActive, false),
    modules: normalizeModules(r.modules),
  }
}

export function normalizeAccountsOverviewList(raw: unknown): AccountOverviewItem[] {
  if (!Array.isArray(raw)) return []
  return raw
    .map((item, position) => normalizeAccountOverviewItem(item, position))
    .filter((item): item is AccountOverviewItem => item !== null)
    .sort((a, b) => a.index - b.index)
}

function normalizeAccountsOverviewResponse(raw: unknown): AccountsOverviewResponse {
  const root = asRecord(raw)
  return {
    success: true,
    activeAccount: optionalNumber(root.activeAccount),
    accounts: normalizeAccountsOverviewList(root.accounts),
  }
}

export function normalizeAlertEvent(raw: unknown): AlertEvent | null {
  if (!raw || typeof raw !== 'object') return null
  const r = asRecord(raw)
  const levelRaw = asString(r.level, 'info')
  const level: AlertEvent['level'] =
    levelRaw === 'error' || levelRaw === 'warn' ? levelRaw : 'info'
  return {
    id: asString(r.id, `${asNumber(r.ts, Date.now())}-${asString(r.kind, 'alert')}`),
    ts: asNumber(r.ts, Date.now()),
    level,
    kind: asString(r.kind, 'info'),
    accountIndex: optionalNumber(r.accountIndex),
    username: asString(r.username, 'System'),
    title: asString(r.title, 'Account alert'),
    detail: asString(r.detail, ''),
  }
}

function normalizeAlertConfig(raw: unknown): AlertConfig {
  const r = asRecord(raw)
  const recentRaw = Array.isArray(r.recentAlerts) ? r.recentAlerts : []
  return {
    enabled: asBoolean(r.enabled, false),
    hasCustomWebhook: asBoolean(r.hasCustomWebhook, false),
    webhookPreview: asString(r.webhookPreview, ''),
    hasDefaultWebhook: asBoolean(r.hasDefaultWebhook, false),
    useDefaultWebhook: asBoolean(r.useDefaultWebhook, true),
    notifyDisconnect: asBoolean(r.notifyDisconnect, true),
    notifyReconnect: asBoolean(r.notifyReconnect, false),
    notifyStreamDrop: asBoolean(r.notifyStreamDrop, true),
    cooldownSec: Math.max(5, asNumber(r.cooldownSec, 60)),
    recentAlerts: recentRaw
      .map((entry) => normalizeAlertEvent(entry))
      .filter((entry): entry is AlertEvent => entry !== null),
  }
}

async function fetchAccountsOverview(
  options?: ApiRequestOptions,
): Promise<AccountsOverviewResponse> {
  const raw = await api.get<unknown>('/api/accounts/overview', { signal: options?.signal })
  return normalizeAccountsOverviewResponse(raw)
}

async function fetchAlertConfig(options?: ApiRequestOptions): Promise<AlertConfig> {
  const raw = await api.get<unknown>('/api/alerts/config', { signal: options?.signal })
  const root = asRecord(raw)
  return normalizeAlertConfig(root.config ?? root)
}

export function useAccountsOverview() {
  const live = useLiveStreamState() === 'live'
  return useQuery({
    queryKey: ACCOUNTS_OVERVIEW_QUERY_KEY,
    queryFn: ({ signal }) => fetchAccountsOverview({ signal }),
    refetchInterval: live ? false : 15_000,
    retry: queryRetry,
  })
}

export function useAlertConfig(enabled = true) {
  return useQuery({
    queryKey: ALERTS_CONFIG_QUERY_KEY,
    queryFn: ({ signal }) => fetchAlertConfig({ signal }),
    enabled,
    retry: queryRetry,
  })
}

export function useSaveAlertConfig() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (input: SaveAlertConfigInput): Promise<AlertConfig> => {
      const response = await api.post<AlertConfigResponse>('/api/alerts/config', input)
      return normalizeAlertConfig(response?.config)
    },
    onSuccess: (config) => {
      queryClient.setQueryData<AlertConfig>(ALERTS_CONFIG_QUERY_KEY, config)
      void queryClient.invalidateQueries({ queryKey: ALERTS_CONFIG_QUERY_KEY })
    },
  })
}

export function useTestAlert() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (): Promise<AlertTestResponse> => {
      const raw = await api.post<unknown>('/api/alerts/test')
      const r = asRecord(raw)
      return {
        success: true,
        delivered: asBoolean(r.delivered, false),
        message: asString(r.message, 'Test alert processed.'),
        config: normalizeAlertConfig(r.config),
      }
    },
    onSuccess: (response) => {
      queryClient.setQueryData<AlertConfig>(ALERTS_CONFIG_QUERY_KEY, response.config)
      void queryClient.invalidateQueries({ queryKey: ALERTS_CONFIG_QUERY_KEY })
    },
  })
}

export function useClearAlerts() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (): Promise<AlertConfig> => {
      const response = await api.post<AlertConfigResponse>('/api/alerts/clear')
      return normalizeAlertConfig(response?.config)
    },
    onSuccess: (config) => {
      queryClient.setQueryData<AlertConfig>(ALERTS_CONFIG_QUERY_KEY, config)
      void queryClient.invalidateQueries({ queryKey: ALERTS_CONFIG_QUERY_KEY })
    },
  })
}
