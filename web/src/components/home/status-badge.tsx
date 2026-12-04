import { StatusPill } from '@/components/ui/status-badge'

import { STATUS_META, resolveStatus } from './status-meta'

export function StatusBadge({ status }: { status: string | null | undefined }) {
  const meta = STATUS_META[resolveStatus(status)]
  return <StatusPill tone={meta.tone} label={meta.label} />
}
