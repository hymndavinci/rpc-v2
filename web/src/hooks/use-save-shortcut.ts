import { useEffect, useRef } from 'react'

/**
 * Registers a Cmd/Ctrl+S keyboard shortcut that triggers `onSave` when
 * `enabled` is true (e.g., a form has unsaved edits and is not currently saving).
 */
export function useSaveShortcut(enabled: boolean, onSave: () => void) {
  const onSaveRef = useRef(onSave)

  useEffect(() => {
    onSaveRef.current = onSave
  })

  useEffect(() => {
    if (!enabled) return

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat || event.altKey) return
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 's') {
        if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return
        event.preventDefault()
        onSaveRef.current()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [enabled])
}
