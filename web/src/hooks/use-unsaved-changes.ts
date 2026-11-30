import { useEffect } from 'react'
import { useBlocker } from 'react-router-dom'

/**
 * Guards against losing unsaved edits on both in-app route transitions
 * (`useBlocker`) and browser tab close/refresh (`beforeunload`).
 */
export function useUnsavedChanges(isDirty: boolean): void {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) =>
      isDirty &&
      (currentLocation.pathname !== nextLocation.pathname ||
        currentLocation.search !== nextLocation.search ||
        currentLocation.hash !== nextLocation.hash),
  )

  useEffect(() => {
    if (blocker.state !== 'blocked') return
    const shouldLeave = window.confirm(
      'Perubahan belum disimpan. Tetap tinggalkan halaman ini?',
    )
    if (shouldLeave) {
      blocker.proceed()
    } else {
      blocker.reset()
    }
  }, [blocker])

  useEffect(() => {
    if (!isDirty) return
    const handleBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', handleBeforeUnload)
    return () => window.removeEventListener('beforeunload', handleBeforeUnload)
  }, [isDirty])
}
