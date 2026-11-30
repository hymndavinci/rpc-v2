import { useEffect, useState } from 'react'

/**
 * Tracks `document.hidden` so polling can slow down while the tab is in the
 * background (same behavior as the legacy dashboard).
 */
export function useDocumentHidden(): boolean {
  const [hidden, setHidden] = useState(() => document.hidden)

  useEffect(() => {
    const update = () => setHidden(document.hidden)
    document.addEventListener('visibilitychange', update)
    return () => document.removeEventListener('visibilitychange', update)
  }, [])

  return hidden
}
