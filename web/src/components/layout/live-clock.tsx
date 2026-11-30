import { useEffect, useState } from 'react'

import { cn } from '@/lib/utils'

const timeFormat = new Intl.DateTimeFormat('en-US', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
})

const dateFormat = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
})

export function LiveClock({ className }: { className?: string }) {
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000)
    return () => window.clearInterval(id)
  }, [])

  return (
    <time
      dateTime={now.toISOString()}
      className={cn(
        'rounded-md border border-separator bg-default/60 px-2 py-1 font-mono text-xs tabular-nums text-muted-foreground',
        className,
      )}
    >
      <span>{timeFormat.format(now)}</span>
      <span className="hidden lg:inline">{` · ${dateFormat.format(now)}`}</span>
    </time>
  )
}
