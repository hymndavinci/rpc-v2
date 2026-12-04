import { useLatency } from '@/api/home'
import { useSession } from '@/api/session'
import { Skeleton } from '@/components/ui/skeleton'
import { cn } from '@/lib/utils'

import { PRESENCE_STATUSES, resolveStatus } from './status-meta'

/** Avatar + name + live presence indicator. */
export function PresenceIdentity() {
  const { data: session } = useSession()
  const { data: telemetry } = useLatency(
    session?.status === 'authenticated' ? session.data.activeAccount : null,
  )

  if (!session || session.status !== 'authenticated') {
    return (
      <div className="flex items-center gap-3" aria-busy="true">
        <Skeleton className="size-10 shrink-0 rounded-[3px]" />
        <div className="space-y-2">
          <Skeleton className="h-4 w-32 rounded-[3px]" />
          <Skeleton className="h-3 w-24 rounded-[3px]" />
        </div>
      </div>
    )
  }

  const data = session.data
  const status = resolveStatus(telemetry?.status ?? data.status ?? 'online')
  const meta = PRESENCE_STATUSES.find((option) => option.value === status)
  const handle =
    data.discriminator && data.discriminator !== '0' ? `#${data.discriminator}` : null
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
          className="size-10 shrink-0 rounded-[3px] border border-border object-cover"
        />
      ) : (
        <div
          aria-hidden="true"
          className="grid size-10 shrink-0 place-items-center rounded-[3px] border border-border bg-secondary font-heading text-sm font-semibold text-foreground"
        >
          {data.username.charAt(0).toUpperCase()}
        </div>
      )}

      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <p className="truncate font-heading text-sm font-semibold leading-tight text-foreground">
            {data.username}
          </p>
          {handle && (
            <span className="rounded-[3px] border border-border bg-secondary px-1.5 py-px font-mono text-xs font-medium text-foreground">
              {handle}
            </span>
          )}
        </div>
        <p className="mt-1 flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
          <span
            aria-hidden="true"
            className={cn('size-2 shrink-0 rounded-[1px]', meta?.dotClassName)}
          />
          <span>{meta?.label ?? status}</span>
          <span className="sr-only">(live)</span>
        </p>
        {customLine ? (
          <p className="mt-1 truncate text-xs text-foreground/85" title={customLine}>
            {customLine}
          </p>
        ) : (
          <p className="mt-1 truncate text-xs text-muted-foreground">No custom status set</p>
        )}
      </div>
    </div>
  )
}
