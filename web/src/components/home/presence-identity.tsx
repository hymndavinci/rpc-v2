import { Skeleton } from '@/components/ui/skeleton'
import { useSession } from '@/api/session'
import { useLatency } from '@/api/home'
import { cn } from '@/lib/utils'

import { PRESENCE_STATUSES, resolveStatus } from './status-badge'

/** Avatar + name + live presence dot, mirroring the legacy identity block. */
export function PresenceIdentity() {
  const { data: session } = useSession()
  const { data: telemetry } = useLatency(session?.status === 'authenticated' ? session.data.activeAccount : null)

  if (!session || session.status !== 'authenticated') {
    return (
      <div className="flex items-center gap-3" aria-busy="true">
        <Skeleton className="size-12 rounded-full" />
        <div className="space-y-2">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-3 w-24" />
        </div>
      </div>
    )
  }

  const data = session.data
  const status = resolveStatus(telemetry?.status ?? data.status ?? 'online')
  const meta = PRESENCE_STATUSES.find((option) => option.value === status)
  const handle = data.discriminator && data.discriminator !== '0' ? `#${data.discriminator}` : null
  const emoji = telemetry?.emoji ?? data.emoji
  const customStatus = telemetry?.customStatus ?? data.customStatus
  const customLine = [emoji, customStatus]
    .filter((part): part is string => typeof part === 'string' && part.trim() !== '')
    .join(' ')

  return (
    <div className="flex items-center gap-3">
      {data.avatarUrl ? (
        <img
          src={data.avatarUrl}
          alt=""
          className="size-12 rounded-full border border-border object-cover"
        />
      ) : (
        <div
          aria-hidden="true"
          className="grid size-12 place-items-center rounded-full border border-border bg-default text-base font-semibold"
        >
          {data.username.charAt(0).toUpperCase()}
        </div>
      )}

      <div className="min-w-0">
        <p className="truncate text-sm font-semibold leading-tight">{data.username}</p>
        <p className="mt-1 flex items-center gap-1 font-mono text-xs text-muted-foreground">
          <span aria-hidden="true" className={cn('size-2 rounded-full', meta?.dotClassName)} />
          <span>
            {status.charAt(0).toUpperCase() + status.slice(1)}
            {handle ? ` ${handle}` : ''}
          </span>
          <span className="sr-only">(live)</span>
        </p>
        {customLine ? (
          <p className="mt-1 truncate text-sm text-foreground/80">{customLine}</p>
        ) : (
          <p className="mt-1 truncate text-sm text-muted-foreground">No custom status</p>
        )}
      </div>
    </div>
  )
}
