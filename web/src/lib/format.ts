const KB = 1024
const MB = 1024 * KB
const GB = 1024 * MB

export function formatBytes(bytes: unknown): string {
  // Missing data is unknown, not zero — show a dash instead of "0 B".
  const value = typeof bytes === 'number' && Number.isFinite(bytes) ? bytes : null
  if (value === null) return '—'
  if (value >= GB) return `${(value / GB).toFixed(2)} GB`
  if (value >= MB) return `${(value / MB).toFixed(2)} MB`
  if (value >= KB) return `${(value / KB).toFixed(1)} KB`
  return `${Math.round(value)} B`
}

export function formatDuration(seconds: unknown): string {
  const total =
    typeof seconds === 'number' && Number.isFinite(seconds)
      ? Math.max(0, Math.floor(seconds))
      : null
  if (total === null) return '—'
  if (total < 60) return `${total}s`

  const days = Math.floor(total / 86_400)
  const hours = Math.floor((total % 86_400) / 3_600)
  const minutes = Math.floor((total % 3_600) / 60)
  const secs = total % 60

  if (days > 0) return hours > 0 ? `${days}d ${hours}h` : `${days}d`
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`
  return `${minutes}m ${secs}s`
}

export function formatMb(megabytes: unknown): string {
  if (typeof megabytes !== 'number' || !Number.isFinite(megabytes)) return '—'
  return formatBytes(megabytes * MB)
}

export function formatDateTime(value: number | string | null | undefined): string {
  if (value === null || value === undefined || value === '') return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}
