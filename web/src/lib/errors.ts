import { ApiError } from '@/api/client'

export const NETWORK_ERROR_MESSAGE = 'Could not reach the server. Please try again.'
export const TIMEOUT_ERROR_MESSAGE = 'The request timed out. Please try again.'

function isNetworkError(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  // `fetch` rejects with a TypeError on DNS/connection failure ("Failed to
  // fetch" in Chromium, "NetworkError" in Firefox); AbortSignal.timeout
  // rejects with a DOMException named TimeoutError.
  if (error.name === 'TimeoutError' || error.name === 'AbortError') return true
  return (
    error instanceof TypeError &&
    (error.message.includes('Failed to fetch') ||
      error.message.includes('NetworkError') ||
      error.message.includes('Network request failed') ||
      error.message.includes('Load failed'))
  )
}

function isTimeoutError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
}

/**
 * Central user-facing error mapping. Backend-provided messages pass through
 * verbatim; raw network/timeout failures become a friendly sentence instead
 * of "Failed to fetch" (same wording as the login page).
 */
export function friendlyErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof ApiError && error.message.trim() !== '') return error.message
  if (isTimeoutError(error)) return TIMEOUT_ERROR_MESSAGE
  if (isNetworkError(error)) return NETWORK_ERROR_MESSAGE
  return fallback
}

/** Backend-provided message when available, otherwise the given fallback. */
export function apiMessage(error: unknown, fallback: string): string {
  return friendlyErrorMessage(error, fallback)
}

/** Alias for `friendlyErrorMessage` used across command and feature modules. */
export function getErrorMessage(error: unknown, fallback: string): string {
  return friendlyErrorMessage(error, fallback)
}
