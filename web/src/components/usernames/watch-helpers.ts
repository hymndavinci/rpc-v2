import type { CheckOutcome, WatchStatus } from '@/api/username-watch'
import type { StatusTone } from '@/components/ui/status-badge'

export function watchStatusMeta(status: WatchStatus): { tone: StatusTone; label: string } {
  switch (status) {
    case 'running':
      return { tone: 'online', label: 'Running' }
    case 'paused':
      return { tone: 'idle', label: 'Paused' }
    case 'completed':
      return { tone: 'info', label: 'Completed' }
    case 'paused_captcha':
      return { tone: 'dnd', label: 'CAPTCHA Paused' }
    case 'paused_error':
      return { tone: 'dnd', label: 'Error Paused' }
    default:
      return { tone: 'offline', label: 'Idle' }
  }
}

export function outcomeMeta(outcome: CheckOutcome): { tone: StatusTone; label: string } {
  switch (outcome) {
    case 'available':
      return { tone: 'online', label: 'Available' }
    case 'taken':
      return { tone: 'offline', label: 'Taken' }
    case 'rate_limited':
      return { tone: 'idle', label: '429 Wait' }
    case 'captcha':
      return { tone: 'dnd', label: 'CAPTCHA' }
    case 'error':
      return { tone: 'dnd', label: 'Error' }
    default:
      return { tone: 'offline', label: 'Pending' }
  }
}

export function formatEta(etaSeconds: number, remaining: number, totalQueued: number): string {
  if (totalQueued === 0) return 'Queue empty'
  if (remaining === 0) return 'Completed'
  if (!Number.isFinite(etaSeconds) || etaSeconds <= 0) return '—'

  const total = Math.floor(etaSeconds)
  if (total < 60) return `~${total}s`

  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60

  if (hours > 0) {
    return minutes > 0 ? `~${hours}h ${minutes}m` : `~${hours}h`
  }
  return seconds > 0 ? `~${minutes}m ${seconds}s` : `~${minutes}m`
}

export function formatCheckTime(timestamp: number): string {
  if (!Number.isFinite(timestamp) || timestamp <= 0) return '—'
  const date = new Date(timestamp)
  if (Number.isNaN(date.getTime())) return '—'
  return date.toLocaleTimeString('en-US', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

export async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text)
      return true
    } catch {
      return false
    }
  }
  return false
}
