import { useCallback, useEffect, useRef, useState } from 'react'

interface SerializedSaveOptions<T> {
  save: (value: T) => Promise<unknown>
  /** Called once per drained batch when the latest save succeeded. */
  onSuccess?: () => void
  /** Called once per drained batch when the latest save failed. */
  onError?: (error: unknown) => void
}

/**
 * Serializes fire-and-forget auto-saves (AI / Reaction toggles). Rapid
 * changes queue instead of racing: while a save is in flight, newer values
 * collapse into a single follow-up save of the latest state, and one toast
 * covers the whole batch instead of one per toggle.
 */
export function useSerializedSave<T>({ save, onSuccess, onError }: SerializedSaveOptions<T>) {
  const callbacksRef = useRef({ save, onSuccess, onError })
  useEffect(() => {
    callbacksRef.current = { save, onSuccess, onError }
  })

  const queuedRef = useRef<T | null>(null)
  const hasQueuedRef = useRef(false)
  const runningRef = useRef(false)
  const [isSaving, setIsSaving] = useState(false)

  const saveValue = useCallback((value: T) => {
    queuedRef.current = value
    hasQueuedRef.current = true
    if (runningRef.current) return
    runningRef.current = true
    setIsSaving(true)
    void (async () => {
      let saved = 0
      let lastError: unknown = null
      while (hasQueuedRef.current) {
        const next = queuedRef.current as T
        queuedRef.current = null
        hasQueuedRef.current = false
        try {
          await callbacksRef.current.save(next)
          saved += 1
          // A later success supersedes an earlier failure: the newest
          // state is what matters, and it landed.
          lastError = null
        } catch (error) {
          lastError = error
        }
      }
      runningRef.current = false
      setIsSaving(false)
      if (lastError !== null) callbacksRef.current.onError?.(lastError)
      else if (saved > 0) callbacksRef.current.onSuccess?.()
    })()
  }, [])

  return { save: saveValue, isSaving }
}
