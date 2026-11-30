import { api, ApiError, readCsrfToken } from './client'

export function rpcQueryKey(accountIndex: number | null) {
  return ['rpc', accountIndex] as const
}
export const RPC_PRESETS_QUERY_KEY = ['rpc-presets'] as const
export const RPC_IMAGES_QUERY_KEY = ['rpc-images'] as const

export type RpcActivityType = 'PLAYING' | 'STREAMING' | 'LISTENING' | 'WATCHING' | 'COMPETING'
export type RpcSpoofType = 'none' | 'crunchyroll' | 'playstation'
export type RpcTimeUnit = 'none' | 'minute' | 'hour' | 'day'

export interface RpcPreset {
  key: string
  name: string
  applicationId: string
  image: string
}

/**
 * Full presence config. Mirrors `defaultData` in commands/rpcManager.js —
 * POST /api/rpc persists the body verbatim, so send every field.
 */
export interface RpcConfig {
  enabled: boolean
  type: RpcActivityType
  name: string
  applicationId: string
  details: string
  state: string
  largeImage: string
  largeText: string
  smallImage: string
  smallText: string
  button1Text: string
  button1Url: string
  button2Text: string
  button2Url: string
  enableProgressBar: boolean
  startTimestamp: number
  endTimestamp: number
  spoofEnabled: boolean
  spoofType: RpcSpoofType
  gameSpoofing: boolean
  selectedGame: string
}

export interface UploadedImage {
  url: string
  filename: string
  size?: number
  uploadedAt?: string
}

export const RPC_IMAGE_MAX_BYTES = 8 * 1024 * 1024
export const RPC_IMAGE_ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp']

const DEFAULT_CONFIG: RpcConfig = {
  enabled: false,
  type: 'PLAYING',
  name: 'Hymn+',
  applicationId: '',
  details: '',
  state: '',
  largeImage: '',
  largeText: '',
  smallImage: '',
  smallText: '',
  button1Text: '',
  button1Url: '',
  button2Text: '',
  button2Url: '',
  enableProgressBar: false,
  startTimestamp: 0,
  endTimestamp: 0,
  spoofEnabled: false,
  spoofType: 'none',
  gameSpoofing: false,
  selectedGame: 'none',
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : ''
}

function asBool(value: unknown): boolean {
  return value === true
}

function asNumber(value: unknown): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : 0
}

function normalizeConfig(raw: unknown): RpcConfig {
  const body = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const type = asString(body.type).toUpperCase()
  const spoofType = asString(body.spoofType)
  return {
    ...DEFAULT_CONFIG,
    enabled: asBool(body.enabled),
    type: (['PLAYING', 'STREAMING', 'LISTENING', 'WATCHING', 'COMPETING'] as const).includes(
      type as RpcActivityType,
    )
      ? (type as RpcActivityType)
      : DEFAULT_CONFIG.type,
    name: asString(body.name),
    applicationId: asString(body.applicationId),
    details: asString(body.details),
    state: asString(body.state),
    largeImage: asString(body.largeImage),
    largeText: asString(body.largeText),
    smallImage: asString(body.smallImage),
    smallText: asString(body.smallText),
    button1Text: asString(body.button1Text),
    button1Url: asString(body.button1Url),
    button2Text: asString(body.button2Text),
    button2Url: asString(body.button2Url),
    enableProgressBar: asBool(body.enableProgressBar),
    startTimestamp: asNumber(body.startTimestamp),
    endTimestamp: asNumber(body.endTimestamp),
    spoofEnabled: asBool(body.spoofEnabled),
    spoofType: (['none', 'crunchyroll', 'playstation'] as const).includes(spoofType as RpcSpoofType)
      ? (spoofType as RpcSpoofType)
      : DEFAULT_CONFIG.spoofType,
    gameSpoofing: asBool(body.gameSpoofing),
    selectedGame: asString(body.selectedGame) || 'none',
  }
}

/** GET /api/rpc — config for the active account (image URLs rewritten to current host). */
export async function fetchRpcConfig(): Promise<RpcConfig> {
  return normalizeConfig(await api.get('/api/rpc'))
}

/** POST /api/rpc — persists the whole config and applies the presence live. */
export async function saveRpcConfig(config: RpcConfig): Promise<void> {
  await api.post('/api/rpc', config)
}

function normalizePresets(raw: unknown): RpcPreset[] {
  if (!raw || typeof raw !== 'object') return []
  return Object.entries(raw as Record<string, unknown>)
    .filter(([key]) => key.trim() !== '')
    .map(([key, value]) => {
      const body = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
      return {
        key,
        name: asString(body.name) || key,
        applicationId: asString(body.applicationId),
        image: asString(body.image),
      }
    })
    .sort((a, b) => a.name.localeCompare(b.name))
}

/** GET /api/rpc/presets */
export async function fetchRpcPresets(): Promise<RpcPreset[]> {
  return normalizePresets(await api.get('/api/rpc/presets'))
}

/** POST /api/rpc/presets — body `{ key, name, applicationId, image? }`. */
export async function addRpcPreset(preset: Omit<RpcPreset, never>): Promise<void> {
  await api.post('/api/rpc/presets', preset)
}

/** DELETE /api/rpc/presets — body `{ key }`. */
export async function deleteRpcPreset(key: string): Promise<void> {
  await api.delete('/api/rpc/presets', { key })
}

/** DELETE /api/rpc/delete-image — body `{ filename }`. */
export async function deleteRpcImage(filename: string): Promise<void> {
  await api.delete('/api/rpc/delete-image', { filename })
}

function toAbsoluteUploadUrl(rawUrl: string): string {
  if (rawUrl.startsWith('/')) return `${window.location.origin}${rawUrl}`
  return rawUrl
}

function normalizeUploadedImages(raw: unknown): UploadedImage[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object'
      ? ((raw as Record<string, unknown>).images ?? (raw as Record<string, unknown>).files)
      : []
  if (!Array.isArray(list)) return []
  const result: UploadedImage[] = []
  for (const item of list) {
    if (typeof item === 'string' && item.trim() !== '') {
      const filename = item.trim()
      result.push({
        filename,
        url: toAbsoluteUploadUrl(`/uploads/rpc/${encodeURIComponent(filename)}`),
      })
      continue
    }
    if (!item || typeof item !== 'object') continue
    const rec = item as Record<string, unknown>
    const filename = asString(rec.filename) || asString(rec.name)
    if (filename === '') continue
    const rawUrl = asString(rec.url) || `/uploads/rpc/${encodeURIComponent(filename)}`
    const size = typeof rec.size === 'number' && Number.isFinite(rec.size) ? rec.size : undefined
    const uploadedAt = typeof rec.uploadedAt === 'string' && rec.uploadedAt !== '' ? rec.uploadedAt : undefined
    result.push({
      filename,
      url: toAbsoluteUploadUrl(rawUrl),
      size,
      uploadedAt,
    })
  }
  return result
}

/**
 * GET /api/rpc/images — server-listed uploaded RPC images (newest first).
 * Gracefully falls back to `[]` if the endpoint returns 404 or is unavailable.
 */
export async function fetchRpcImages(): Promise<UploadedImage[]> {
  try {
    return normalizeUploadedImages(await api.get('/api/rpc/images'))
  } catch {
    return []
  }
}

/**
 * POST /api/rpc/upload-image — multipart with field name `image`
 * (dashboard route mounts `rpcUpload.single('image')`). Uses XHR so callers
 * can surface real upload progress.
 */
export function uploadRpcImage(
  file: File,
  onProgress?: (percent: number) => void,
): Promise<UploadedImage> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', '/api/rpc/upload-image')
    xhr.withCredentials = true
    xhr.setRequestHeader('Accept', 'application/json')
    const csrfToken = readCsrfToken()
    if (csrfToken) {
      xhr.setRequestHeader('x-csrf-token', csrfToken)
    }

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.min(100, Math.round((event.loaded / event.total) * 100)))
      }
    }

    xhr.onload = () => {
      let body: unknown
      try {
        body = xhr.responseText === '' ? undefined : JSON.parse(xhr.responseText)
      } catch {
        body = undefined
      }
      const record = body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
      if (xhr.status < 200 || xhr.status >= 300 || record.success === false) {
        const message =
          typeof record.error === 'string' && record.error.trim() !== ''
            ? record.error
            : typeof record.message === 'string' && record.message.trim() !== ''
              ? record.message
              : `Upload failed with status ${xhr.status}`
        reject(new ApiError(xhr.status, message))
        return
      }
      // Keep the URL absolute and consistent with the current origin so the
      // preview <img> and Discord both resolve it. The backend already returns
      // an absolute URL; this only patches a relative path if one slips through.
      const rawUrl = String(record.url ?? '')
      const url = rawUrl.startsWith('/') ? `${window.location.origin}${rawUrl}` : rawUrl
      resolve({ url, filename: String(record.filename ?? '') })
    }

    xhr.onerror = () => reject(new ApiError(0, 'Network error during upload.'))

    const body = new FormData()
    body.append('image', file)
    xhr.send(body)
  })
}
