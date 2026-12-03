import { useCallback, useEffect, useRef } from 'react'
import { useBlocker } from 'react-router-dom'

export interface UnsavedChangesPrompt {
  open: boolean
  proceed: () => void
  stay: () => void
}

/**
 * Guards against losing unsaved edits on both in-app route transitions
 * (`useBlocker`) and browser tab close/refresh (`beforeunload`).
 *
 * Returns state + callbacks for rendering a HeroUI `AlertDialog` (via
 * `<UnsavedChangesDialog />`) instead of blocking the UI thread with native
 * `window.confirm()`.
 */
export function useUnsavedChanges(isDirty: boolean): UnsavedChangesPrompt {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      isDirty &&
      (currentLocation.pathname !== nextLocation.pathname ||
        currentLocation.search !== nextLocation.search ||
        currentLocation.hash !== nextLocation.hash),
  )

  const proceedingRef = useRef(false)

  useEffect(() => {
    if (blocker.state !== 'blocked') {
      proceedingRef.current = false
    }
  }, [blocker.state])

  useEffect(() => {
    if (!isDirty) return
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [isDirty])

  const proceed = useCallback(() => {
    if (blocker.state === 'blocked') {
      proceedingRef.current = true
      blocker.proceed()
    }
  }, [blocker])

  const stay = useCallback(() => {
    if (proceedingRef.current) return
    if (blocker.state === 'blocked') blocker.reset()
  }, [blocker])

  return {
    open: blocker.state === 'blocked',
    proceed,
    stay,
  }
}
