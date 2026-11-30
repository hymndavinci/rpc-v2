import { useQuery } from '@tanstack/react-query'

import { api, queryRetry } from './client'

export interface SysinfoCpu {
  brand?: string
  cores?: number
  usage?: number
}

export interface SysinfoRam {
  total?: number
  used?: number
  free?: number
  percent?: number
}

export interface SysinfoDisk {
  total?: number
  used?: number
  free?: number
  percent?: number
}

export interface SysinfoOs {
  platform?: string
  distro?: string
  uptime?: number
}

export interface Sysinfo {
  cpu?: SysinfoCpu
  ram?: SysinfoRam
  disk?: SysinfoDisk
  os?: SysinfoOs
}

export interface OpsStorageEntry {
  bytes?: number
  human?: string
}

export interface BackupItem {
  name: string
  size?: number
  sizeHuman?: string
  modifiedAt?: string
  /** Optional flag for legacy AES-256-GCM encrypted archives (`.enc` suffix). */
  encrypted?: boolean
}

export type BackupMode = 'full' | 'core'
export type BackupFormat = 'tar.gz' | 'zip'

export interface CreateBackupOptions {
  mode?: BackupMode
  format?: BackupFormat
}

export interface CreatedBackup {
  name: string
  size?: number
  sizeHuman?: string
  mode?: string
  format?: string
  fileCount?: number
  durationMs?: number
}

export interface EnvSetting {
  key: string
  value: string
}

export interface OpsProcessInfo {
  pid?: number
  node?: string
  uptimeSeconds?: number
  memory?: { rss?: number; heapUsed?: number; heapTotal?: number }
}

export interface OpsStatus {
  generatedAt?: string
  process?: OpsProcessInfo
  storage?: Record<string, OpsStorageEntry>
  disk?: SysinfoDisk & { totalHuman?: string; usedHuman?: string; freeHuman?: string }
  backups?: { dir?: string; items?: BackupItem[] }
  env?: { settings?: EnvSetting[] }
}

export interface DebugRuntime {
  node?: string
  pid?: number
  uptime?: number
  env?: string
  memory?: Record<string, number>
}

export interface DebugRoutes {
  count?: number
  routes?: Array<{ methods?: string[]; path?: string }>
}

export function useSysinfo() {
  return useQuery({
    queryKey: ['sysinfo'],
    queryFn: () => api.get<Sysinfo>('/api/sysinfo'),
    refetchInterval: 5_000,
    retry: queryRetry,
  })
}

export function useOpsStatus() {
  return useQuery({
    queryKey: ['ops', 'status'],
    queryFn: () => api.get<OpsStatus>('/api/ops/status'),
    refetchInterval: 30_000,
    retry: queryRetry,
  })
}

export function useDebugRuntime(enabled: boolean) {
  return useQuery({
    queryKey: ['debug', 'runtime'],
    queryFn: () => api.get<DebugRuntime>('/api/debug/runtime'),
    enabled,
    staleTime: 30_000,
    retry: false,
  })
}

export function useDebugRoutes(enabled: boolean) {
  return useQuery({
    queryKey: ['debug', 'routes'],
    queryFn: () => api.get<DebugRoutes>('/api/debug/routes'),
    enabled,
    staleTime: 60_000,
    retry: false,
  })
}

export async function cleanupWorkerOutputs() {
  return api.post<{ removed?: number; bytesHuman?: string }>(
    '/api/ops/cleanup-worker-outputs',
    {},
  )
}

export async function deleteBackup(name: string) {
  return api.delete(`/api/ops/backups/${encodeURIComponent(name)}`)
}

/**
 * Creates a plain backup archive (`.tar.gz` or `.zip`) without encryption.
 */
export async function createBackup(options: CreateBackupOptions = {}) {
  return api.post<{ success: boolean; encrypted?: boolean; backup: CreatedBackup }>(
    '/api/ops/backup',
    {
      mode: options.mode ?? 'full',
      format: options.format ?? 'tar.gz',
    },
  )
}

/**
 * Downloads a backup archive via fetch (instead of a plain link) so error
 * responses surface as an ApiError the UI can show in a toast, rather than
 * navigating to a raw JSON page.
 */
export async function downloadBackup(name: string) {
  const blob = await api.download(`/api/ops/backups/${encodeURIComponent(name)}/download`)
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = name
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  // Revoke after a tick so the browser has started the download.
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
