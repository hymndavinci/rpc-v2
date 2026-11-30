export class ApiError extends Error {
  readonly status: number
  readonly success: false

  constructor(status: number, message: string) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.success = false
  }
}

type RequestOptions = Omit<RequestInit, 'body'> & { json?: unknown }

/**
 * Every request aborts after 30s: without a timeout, polling + React Query
 * retries pile up requests while the backend stalls.
 */
export const REQUEST_TIMEOUT_MS = 30_000

const CSRF_COOKIE = 'csrf-token'
const CSRF_HEADER = 'x-csrf-token'

/** Reads the double-submit CSRF token the server sets per session. */
export function readCsrfToken(): string | null {
  if (typeof document === 'undefined') return null
  for (const part of document.cookie.split(';')) {
    const [name, ...rest] = part.trim().split('=')
    if (name === CSRF_COOKIE) {
      const value = rest.join('=')
      return value === '' ? null : decodeURIComponent(value)
    }
  }
  return null
}

function extractMessage(body: unknown, fallback: string): string {
  if (body && typeof body === 'object') {
    const record = body as Record<string, unknown>
    if (typeof record.error === 'string' && record.error.trim() !== '') return record.error
    if (typeof record.message === 'string' && record.message.trim() !== '') return record.message
  }
  return fallback
}

async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const { json, headers, ...rest } = options
  const method = (rest.method ?? 'GET').toUpperCase()
  const isMutation = method !== 'GET' && method !== 'HEAD'
  const csrfToken = isMutation ? readCsrfToken() : null

  const response = await fetch(path, {
    credentials: 'same-origin',
    // Callers may still pass their own signal; it overrides this default.
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    ...rest,
    headers: {
      // The legacy server content-negotiates (e.g. POST /update-status
      // redirects to HTML unless JSON is explicitly accepted).
      Accept: 'application/json',
      ...(json !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(csrfToken ? { [CSRF_HEADER]: csrfToken } : {}),
      ...headers,
    },
    body: json !== undefined ? JSON.stringify(json) : undefined,
  })

  const text = await response.text()
  let body: unknown
  try {
    body = text === '' ? undefined : (JSON.parse(text) as unknown)
  } catch {
    body = undefined
  }

  if (!response.ok || (body !== null && typeof body === 'object' && (body as Record<string, unknown>).success === false)) {
    throw new ApiError(
      response.status,
      extractMessage(body, `Request failed with status ${response.status}`),
    )
  }

  return body as T
}

/**
 * Binary download (e.g. backup archives). Unlike `request` this has no 30s
 * timeout: a user-initiated file download may legitimately take longer, and
 * aborting it mid-stream would corrupt the file. On failure the server's
 * JSON error is parsed and thrown as ApiError, so callers get the backend's
 * message (e.g. 410 for plaintext backups that are no longer served).
 */
async function download(path: string): Promise<Blob> {
  const response = await fetch(path, { credentials: 'same-origin' })
  if (!response.ok) {
    const text = await response.text()
    let body: unknown
    try {
      body = text === '' ? undefined : (JSON.parse(text) as unknown)
    } catch {
      body = undefined
    }
    throw new ApiError(
      response.status,
      extractMessage(body, `Download failed with status ${response.status}`),
    )
  }
  return response.blob()
}

export const api = {
  get: <T>(path: string) => request<T>(path),
  post: <T>(path: string, json?: unknown) => request<T>(path, { method: 'POST', json }),
  put: <T>(path: string, json?: unknown) => request<T>(path, { method: 'PUT', json }),
  patch: <T>(path: string, json?: unknown) => request<T>(path, { method: 'PATCH', json }),
  delete: <T>(path: string, json?: unknown) => request<T>(path, { method: 'DELETE', json }),
  download,
}

/**
 * TanStack Query retry policy shared by every polled query. Client errors
 * (4xx, e.g. 401 after session expiry or 422 validation) fail identically on
 * retry, so only 408/429 among them are retried; network/5xx errors retry up
 * to `maxRetries` attempts.
 */
export function createQueryRetry(maxRetries = 3) {
  return (failureCount: number, error: Error): boolean => {
    if (
      error instanceof ApiError &&
      error.status >= 400 &&
      error.status < 500 &&
      error.status !== 408 &&
      error.status !== 429
    ) {
      return false
    }
    return failureCount < maxRetries
  }
}

export const queryRetry = createQueryRetry()
