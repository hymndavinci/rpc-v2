import { useEffect, useMemo, useRef, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { SearchIcon } from 'lucide-react'
import { toast } from '@heroui/react'

import {
  mirrorQueryKey,
  deleteMirrorRule,
  fetchMirrorRules,
  addMirrorRule,
  type MirrorRule,
} from '@/api/commands'
import { getErrorMessage } from '@/lib/errors'
import { useSession } from '@/api/session'
import { PageHeader } from '@/components/commands/page-header'
import { ListStates } from '@/components/commands/list-states'
import { MirrorAddDialog } from '@/components/commands/mirror-add-dialog'
import { MirrorRuleCard } from '@/components/commands/mirror-rule-card'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'

const PAUSED_STORAGE_PREFIX = 'bunny:mirror-paused:'
const LEGACY_PAUSED_STORAGE_PREFIXES = [
  'bunnyjellycat:mirror-paused:',
  'hymnplus:mirror-paused:',
] as const

function pausedStorageKey(accountKey: number | null): string {
  return `${PAUSED_STORAGE_PREFIX}${accountKey ?? 'none'}`
}

/** Paused rules are local-only (the backend has no pause); persist them so a
 * refresh does not lose them. Stored per account; entries are validated on
 * load and anything malformed is dropped. */
function loadPausedRules(accountKey: number | null): Record<string, MirrorRule> {
  try {
    const suffix = accountKey ?? 'none'
    let raw = localStorage.getItem(pausedStorageKey(accountKey))
    if (raw === null) {
      for (const prefix of LEGACY_PAUSED_STORAGE_PREFIXES) {
        raw = localStorage.getItem(`${prefix}${suffix}`)
        if (raw !== null) break
      }
    }
    if (!raw) return {}
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return {}
    const result: Record<string, MirrorRule> = {}
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (!value || typeof value !== 'object') continue
      const rule = value as Record<string, unknown>
      if (typeof rule.sourceId !== 'string' || typeof rule.targetId !== 'string') continue
      result[key] = {
        sourceId: rule.sourceId,
        targetId: rule.targetId,
        mode: typeof rule.mode === 'string' ? rule.mode : 'normal',
      }
    }
    return result
  } catch {
    return {}
  }
}

/**
 * Active mirror pairs. The backend only exposes start (POST) and stop
 * (DELETE): pausing a rule stops it server-side and keeps the card around
 * locally so it can be re-enabled without retyping the channels.
 */
export function MirrorPage() {
  const queryClient = useQueryClient()
  const { data: session } = useSession()
  const accountKey =
    session && session.status === 'authenticated' ? session.data.activeAccount : null
  const query = useQuery({
    queryKey: mirrorQueryKey(accountKey),
    queryFn: ({ signal }) => fetchMirrorRules({ signal }),
  })

  const [paused, setPaused] = useState<Record<string, MirrorRule>>(() =>
    loadPausedRules(accountKey),
  )
  const [search, setSearch] = useState('')
  const [editingRule, setEditingRule] = useState<MirrorRule | null>(null)
  const [prevAccountKey, setPrevAccountKey] = useState(accountKey)

  if (accountKey !== prevAccountKey) {
    setPrevAccountKey(accountKey)
    setPaused(loadPausedRules(accountKey))
    setEditingRule(null)
  }

  // Read through a ref so the persist effect below only writes under the
  // account that owns the current paused set.
  const accountKeyRef = useRef(accountKey)
  useEffect(() => {
    accountKeyRef.current = accountKey
  }, [accountKey])

  // Persist every pause/resume/delete so a refresh keeps the paused cards.
  useEffect(() => {
    try {
      localStorage.setItem(
        pausedStorageKey(accountKeyRef.current),
        JSON.stringify(paused),
      )
    } catch {
      // Storage full or unavailable: pausing still works for this session.
    }
  }, [paused])

  const invalidate = (targetAccount: number | null = accountKey) =>
    queryClient.invalidateQueries({ queryKey: mirrorQueryKey(targetAccount) })

  const stopMutation = useMutation({
    mutationFn: deleteMirrorRule,
    onSuccess: async () => {
      await invalidate()
      toast.success('Mirror paused')
    },
    onError: (error) => toast.danger(getErrorMessage(error, 'Could not pause the mirror.')),
  })

  const startMutation = useMutation({
    mutationFn: addMirrorRule,
    onError: (error) => toast.danger(getErrorMessage(error, 'Could not resume the mirror.')),
  })

  const removeMutation = useMutation({
    mutationFn: deleteMirrorRule,
    onSuccess: async () => {
      await invalidate()
      toast.success('Mirror deleted')
    },
    onError: (error) => toast.danger(getErrorMessage(error, 'Could not delete the mirror.')),
  })

  const rules = useMemo(() => {
    const active = query.data ?? []
    const activeIds = new Set(active.map((rule) => rule.sourceId))
    // Drop locally paused cards that came back active after a refetch.
    const stillPaused = Object.values(paused).filter((rule) => !activeIds.has(rule.sourceId))
    return [...active, ...stillPaused]
  }, [query.data, paused])

  const filteredRules = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (q === '') return rules
    return rules.filter((rule) => {
      const haystack = [
        rule.sourceName ?? '',
        rule.targetName ?? '',
        rule.sourceId,
        rule.targetId,
        rule.mode,
      ]
        .join(' ')
        .toLowerCase()
      return haystack.includes(q)
    })
  }, [rules, search])

  // Prune paused entries that came back active so localStorage does not keep
  // stale rules forever (e.g. resumed from another browser). Render-phase
  // adjustment: React re-renders before committing when the server list
  // changes, so no stale card is ever painted.
  const [prevActiveRules, setPrevActiveRules] = useState(query.data)
  if (query.data !== prevActiveRules) {
    setPrevActiveRules(query.data)
    if (query.data) {
      const activeIds = new Set(query.data.map((rule) => rule.sourceId))
      setPaused((current) => {
        let changed = false
        const next = { ...current }
        for (const id of Object.keys(next)) {
          if (activeIds.has(id)) {
            delete next[id]
            changed = true
          }
        }
        return changed ? next : current
      })
    }
  }

  const busy = stopMutation.isPending || startMutation.isPending || removeMutation.isPending
  const activeCount = rules.filter((rule) => !paused[rule.sourceId]).length
  const pausedCount = rules.length - activeCount

  const handleToggle = (rule: MirrorRule, next: boolean) => {
    if (next) {
      setPaused((current) => {
        const { [rule.sourceId]: _removed, ...rest } = current
        return rest
      })
      startMutation.mutate(
        { sourceId: rule.sourceId, targetId: rule.targetId, mode: rule.mode },
        {
          onSuccess: async () => {
            await invalidate()
            toast.success('Mirror resumed')
          },
          onError: () => setPaused((current) => ({ ...current, [rule.sourceId]: rule })),
        },
      )
    } else {
      setPaused((current) => ({ ...current, [rule.sourceId]: rule }))
      stopMutation.mutate(rule.sourceId, {
        onError: () =>
          setPaused((current) => {
            const { [rule.sourceId]: _revert, ...rest } = current
            return rest
          }),
      })
    }
  }

  const handleDelete = (rule: MirrorRule) => {
    setPaused((current) => {
      const { [rule.sourceId]: _removed, ...rest } = current
      return rest
    })
    removeMutation.mutate(rule.sourceId)
  }

  const isLoading = query.isPending

  return (
    <div className="space-y-4">
      <PageHeader
        title="Mirror"
        description="Forward every message from source channels into target channels."
        actions={<MirrorAddDialog key={accountKey ?? 'none'} disabled={isLoading || query.isError} />}
      />

      <Card>
        <CardHeader>
          <CardTitle>Active mirrors</CardTitle>
          <CardDescription>
            {rules.length > 0
              ? `${activeCount} active · ${pausedCount} paused.`
              : 'No channel pairs configured yet.'}
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          {rules.length > 0 && (
            <div className="relative">
              <SearchIcon
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Filter by channel name, ID, or mode…"
                aria-label="Filter mirror rules"
                className="pl-8 text-sm"
              />
            </div>
          )}

          <ListStates
            isLoading={isLoading}
            error={query.isError ? query.error : undefined}
            onRetry={() => void query.refetch()}
            isEmpty={rules.length === 0}
            emptyTitle="No mirrors yet"
            emptyDescription="Add a mirror to start copying messages between channels."
            emptyAction={!isLoading && !query.isError ? <MirrorAddDialog /> : undefined}
            skeletonRows={3}
          >
            {filteredRules.length === 0 ? (
              <div className="flex flex-col items-center gap-2 rounded-[3px] border border-dashed border-separator bg-secondary/40 py-6 text-center text-xs text-muted-foreground">
                <p>No mirror rules match &ldquo;{search.trim()}&rdquo;.</p>
                <Button type="button" variant="outline" size="xs" onClick={() => setSearch('')}>
                  Clear search
                </Button>
              </div>
            ) : (
              <ul className="space-y-3" aria-label="Mirror rules">
                {filteredRules.map((rule) => (
                  <li key={rule.sourceId}>
                    <MirrorRuleCard
                      rule={rule}
                      running={!paused[rule.sourceId]}
                      busy={busy}
                      onToggle={handleToggle}
                      onEdit={setEditingRule}
                      onDelete={handleDelete}
                    />
                  </li>
                ))}
              </ul>
            )}
          </ListStates>
        </CardContent>
      </Card>

      <MirrorAddDialog
        open={editingRule !== null}
        onOpenChange={(next) => {
          if (!next) setEditingRule(null)
        }}
        initialRule={editingRule}
        initialWasPaused={editingRule ? Boolean(paused[editingRule.sourceId]) : false}
        onEditComplete={(oldSourceId) => {
          setPaused((current) => {
            if (!(oldSourceId in current)) return current
            const { [oldSourceId]: _removed, ...rest } = current
            return rest
          })
        }}
      />
    </div>
  )
}
