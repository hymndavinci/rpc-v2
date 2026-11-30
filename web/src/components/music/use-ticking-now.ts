import { useEffect, useState } from 'react'

/**
 * Re-renders once per second while `enabled` so the playhead position can be
 * interpolated between status polls without extra network traffic.
 */
export function useTickingNow(enabled: boolean): number {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!enabled) return
    // Elapsed time is clamped at 0 during the first second after (re-)enabling,
    // so no immediate reset tick is needed here.
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [enabled])

  return now
}
