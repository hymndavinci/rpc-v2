import { useMemo } from 'react'
import type { LucideIcon } from 'lucide-react'
import {
  CircleCheckIcon,
  CircleDashedIcon,
  PlayIcon,
  TargetIcon,
  UserIcon,
  XCircleIcon,
} from 'lucide-react'

import type { QuestCard, QuestStatusData } from '@/api/quest'
import { useSession } from '@/api/session'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent } from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'

const STATUS_META: Record<
  QuestCard['status'],
  { label: string; icon: LucideIcon; variant: 'default' | 'secondary' | 'destructive' | 'outline' }
> = {
  active: { label: 'Active', icon: PlayIcon, variant: 'default' },
  completed: { label: 'Completed', icon: CircleCheckIcon, variant: 'secondary' },
  failed: { label: 'Failed', icon: XCircleIcon, variant: 'destructive' },
  unknown: { label: 'Tracked', icon: CircleDashedIcon, variant: 'outline' },
}

const TIMESTAMP_PREFIX_RE = /^\[\d{1,2}:\d{2}(?::\d{2})?(?:\s*[AP]M)?\]\s*/i
const BRACKET_TAG_RE = /^\[([^\]]+)\]\s*(.+)$/
const SYSTEM_TAG_RE = /^(system|info|warn|warning|error|debug|akun\s+\d+|quest(?::\w+)?)$/i
const PROGRESS_RE = /(\d+)\s*\/\s*(\d+)\s*s?\b/
const REWARD_RE = /reward\s*[:-]\s*([^|\n]+)/i
const ORBS_RE = /\b(\d+\s+orbs?)\b/i
const COMPLETED_RE = /\b(completed|complete|claimed)\b|✅/i
const FAILED_RE = /\b(error|failed|fail|unsupported|too many .* errors|gagal)\b|❌/i
const ACTIVE_RE = /\b(processing|enrolling|task:|progress:|heartbeat|resynced|continuing)\b/i

function parseQuestsFromLogs(logs: string[]): QuestCard[] {
  const byName = new Map<string, QuestCard>()

  for (const rawLine of logs) {
    const cleaned = rawLine.trim().replace(TIMESTAMP_PREFIX_RE, '')
    const match = BRACKET_TAG_RE.exec(cleaned)
    if (!match) continue

    const questName = match[1]?.trim() ?? ''
    const body = match[2]?.trim() ?? ''
    if (questName === '' || body === '' || SYSTEM_TAG_RE.test(questName)) continue
    if (/^\d{1,2}:\d{2}/.test(questName)) continue

    const existing = byName.get(questName) ?? {
      id: `log-${questName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      name: questName,
      status: 'unknown' as const,
    }

    const progressMatch = PROGRESS_RE.exec(body)
    if (progressMatch) {
      const current = Number.parseInt(progressMatch[1] ?? '0', 10)
      const target = Number.parseInt(progressMatch[2] ?? '0', 10)
      if (Number.isFinite(current) && Number.isFinite(target) && target > 0) {
        existing.progress = {
          current: Math.min(current, target),
          target,
          percent: Math.min(100, Math.round((current / target) * 100)),
        }
      }
    }

    const rewardMatch = REWARD_RE.exec(body) ?? ORBS_RE.exec(body)
    if (rewardMatch?.[1]) {
      existing.reward = rewardMatch[1].trim()
    }

    if (COMPLETED_RE.test(body)) {
      existing.status = 'completed'
      if (existing.progress && existing.progress.target > 0) {
        existing.progress = {
          current: existing.progress.target,
          target: existing.progress.target,
          percent: 100,
        }
      }
    } else if (FAILED_RE.test(body) && existing.status !== 'completed') {
      existing.status = 'failed'
    } else if (ACTIVE_RE.test(body) && existing.status !== 'completed') {
      existing.status = 'active'
    }

    byName.set(questName, existing)
  }

  return Array.from(byName.values())
}

function QuestCardItem({ quest }: { quest: QuestCard }) {
  const meta = STATUS_META[quest.status]
  const StatusIcon = meta.icon

  return (
    <Card size="sm">
      <CardContent className="space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <p className="min-w-0 text-sm leading-snug font-medium">{quest.name}</p>
          <Badge variant={meta.variant}>
            <StatusIcon aria-hidden="true" />
            {meta.label}
          </Badge>
        </div>
        {quest.progress && (
          <div>
            <div className="mb-1 flex items-center justify-between text-xs text-muted-foreground">
              <span>Progress</span>
              <span aria-label={`Progress ${quest.progress.percent} percent`}>
                {quest.progress.current}/{quest.progress.target || '?'} · {quest.progress.percent}%
              </span>
            </div>
            <Progress value={quest.progress.percent} aria-label={`${quest.name} progress`} />
          </div>
        )}
        {quest.reward && (
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <TargetIcon aria-hidden="true" className="size-3.5 shrink-0" />
            Reward: <span className="font-medium text-foreground">{quest.reward}</span>
          </p>
        )}
      </CardContent>
    </Card>
  )
}

interface QuestStatusCardsProps {
  data: QuestStatusData
}

/**
 * Active account status summary, 3-chip quest counts, and per-quest progress
 * cards (falling back to log-parsed quests when the backend list is empty).
 */
export function QuestStatusCards({ data }: QuestStatusCardsProps) {
  const { data: session } = useSession()
  const authSession = session?.status === 'authenticated' ? session.data : null

  const activeAccountMeta = useMemo(() => {
    if (!authSession) return null
    const matched = authSession.accounts.find((acc) => acc.index === authSession.activeAccount)
    const displayName = matched?.username ?? authSession.tag ?? authSession.username
    return {
      name: displayName,
      avatarUrl: authSession.avatarUrl,
      slotLabel:
        authSession.activeAccount !== null ? `Account #${authSession.activeAccount + 1}` : null,
      initials: displayName.slice(0, 2).toUpperCase(),
    }
  }, [authSession])

  const parsedFallbackQuests = useMemo(
    () => (data.quests.length === 0 ? parseQuestsFromLogs(data.logs) : []),
    [data.quests.length, data.logs],
  )

  const displayedQuests = data.quests.length > 0 ? data.quests : parsedFallbackQuests
  const usingLogFallback = data.quests.length === 0 && parsedFallbackQuests.length > 0

  const activeCount = displayedQuests.filter((q) => q.status === 'active').length
  const completedCount = displayedQuests.filter((q) => q.status === 'completed').length
  const failedCount = displayedQuests.filter((q) => q.status === 'failed').length

  return (
    <section aria-label="Quest status" className="space-y-3">
      <Card size="sm">
        <CardContent className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <Badge variant={data.isRunning ? 'default' : 'outline'}>
              <PlayIcon
                aria-hidden="true"
                className={data.isRunning ? 'animate-pulse' : undefined}
              />
              {data.isRunning ? 'Quest engine running' : 'Idle'}
            </Badge>

            {activeAccountMeta && (
              <div className="flex items-center gap-2 rounded-md border bg-default/40 px-2 py-1">
                <Avatar size="sm" className="size-5">
                  {activeAccountMeta.avatarUrl && (
                    <AvatarImage src={activeAccountMeta.avatarUrl} alt={activeAccountMeta.name} />
                  )}
                  <AvatarFallback className="text-[10px]">
                    {activeAccountMeta.initials || <UserIcon className="size-3" />}
                  </AvatarFallback>
                </Avatar>
                <span className="max-w-44 truncate text-xs font-medium">
                  {activeAccountMeta.name}
                </span>
                {activeAccountMeta.slotLabel && (
                  <span className="hidden text-[11px] text-muted-foreground sm:inline">
                    · {activeAccountMeta.slotLabel}
                  </span>
                )}
              </div>
            )}
          </div>

          <div
            className="flex flex-wrap items-center gap-1.5"
            aria-label="Quest run summary counts"
          >
            <Badge variant={activeCount > 0 ? 'default' : 'outline'} className="font-mono text-xs">
              <PlayIcon aria-hidden="true" className="size-3" />
              Active: {activeCount}
            </Badge>
            <Badge
              variant={completedCount > 0 ? 'secondary' : 'outline'}
              className="font-mono text-xs"
            >
              <CircleCheckIcon aria-hidden="true" className="size-3 text-emerald-500" />
              Completed: {completedCount}
            </Badge>
            <Badge
              variant={failedCount > 0 ? 'destructive' : 'outline'}
              className="font-mono text-xs"
            >
              <XCircleIcon aria-hidden="true" className="size-3" />
              Failed: {failedCount}
            </Badge>
          </div>
        </CardContent>
      </Card>

      {displayedQuests.length > 0 && (
        <div className="space-y-2">
          {usingLogFallback && (
            <p className="text-xs text-muted-foreground">
              Showing quest progress detected from recent logs.
            </p>
          )}
          <div
            className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
            aria-label={`${displayedQuests.length} quests`}
          >
            {displayedQuests.map((quest) => (
              <QuestCardItem key={quest.id} quest={quest} />
            ))}
          </div>
        </div>
      )}
    </section>
  )
}
