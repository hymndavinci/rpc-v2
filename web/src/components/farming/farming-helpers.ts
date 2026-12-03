import type {
  BreakStatus,
  FarmingRunStatus,
  FisherConfig,
  OwoConfig,
} from '@/api/farming'
import type { LiveLogQuickFilter } from '@/components/ui/live-log-panel'

export type FarmingTab = 'fisher' | 'owo'

export const FARMING_LOG_FILTERS: LiveLogQuickFilter[] = [
  { id: 'all', label: 'All', match: () => true },
  {
    id: 'captcha',
    label: 'CAPTCHA / Warn',
    match: (line) => /captcha|verifikasi|verify|break|istirahat|cooldown|backoff/i.test(line),
  },
  {
    id: 'errors',
    label: 'Errors',
    match: (line) => /\[!\]|\b(error|fail|failed|gagal)\b/i.test(line),
  },
]

export function formatShortTime(ts: number): string {
  if (!ts) return '--:--:--'
  const d = new Date(ts)
  const hh = String(d.getHours()).padStart(2, '0')
  const mm = String(d.getMinutes()).padStart(2, '0')
  const ss = String(d.getSeconds()).padStart(2, '0')
  return `${hh}:${mm}:${ss}`
}

export function formatBreakKpi(breakStatus: BreakStatus, status: FarmingRunStatus): {
  value: string
  subtext: string
} {
  if (!breakStatus.enabled) {
    return { value: 'Disabled', subtext: 'Anti-24/7 off' }
  }
  if (breakStatus.onBreak || status === 'BREAK') {
    return {
      value: breakStatus.remainingText || 'Active',
      subtext: breakStatus.reason || 'On scheduled break',
    }
  }
  if (status === 'STOPPED') {
    return { value: 'Ready', subtext: `${breakStatus.breaksTaken} breaks taken` }
  }
  return {
    value: breakStatus.nextBreakText ? `In ${breakStatus.nextBreakText}` : 'Scheduled',
    subtext: `${breakStatus.breaksTaken} breaks taken`,
  }
}

export function cloneFisherConfig(cfg: FisherConfig): FisherConfig {
  return {
    ...cfg,
    breakConfig: { ...cfg.breakConfig },
  }
}

export function cloneOwoConfig(cfg: OwoConfig): OwoConfig {
  return {
    ...cfg,
    commands: {
      hunt: { ...cfg.commands.hunt },
      battle: { ...cfg.commands.battle },
      owoText: { ...cfg.commands.owoText },
      pray: { ...cfg.commands.pray },
      curse: { ...cfg.commands.curse },
      daily: { ...cfg.commands.daily },
      cookie: { ...cfg.commands.cookie },
      lottery: { ...cfg.commands.lottery },
      sell: { ...cfg.commands.sell, rarities: [...cfg.commands.sell.rarities] },
      sac: { ...cfg.commands.sac, rarities: [...cfg.commands.sac.rarities] },
      coinflip: { ...cfg.commands.coinflip },
      slots: { ...cfg.commands.slots },
    },
    breakConfig: { ...cfg.breakConfig },
  }
}
