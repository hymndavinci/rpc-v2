import { ArrowRightIcon, PencilIcon } from 'lucide-react'

import type { MirrorRule } from '@/api/commands'
import { ConfirmDeleteButton } from '@/components/commands/confirm-delete-button'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'

interface MirrorRuleCardProps {
  rule: MirrorRule
  running: boolean
  busy: boolean
  onToggle: (rule: MirrorRule, next: boolean) => void
  onEdit: (rule: MirrorRule) => void
  onDelete: (rule: MirrorRule) => void
}

function formatStartTime(iso?: string): string | null {
  if (!iso) return null
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return null
  return date.toLocaleString()
}

/** One source → target pair with mode badge, enable switch, edit and delete. */
export function MirrorRuleCard({ rule, running, busy, onToggle, onEdit, onDelete }: MirrorRuleCardProps) {
  const sourceName = rule.sourceName ?? rule.sourceId
  const targetName = rule.targetName ?? rule.targetId
  const startedAt = formatStartTime(rule.startTime)

  return (
    <div className="flex flex-col gap-3 rounded-[3px] border border-separator bg-secondary/40 p-3 sm:flex-row sm:items-center">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center gap-2 text-sm">
          <span className="min-w-0 truncate font-semibold text-foreground">{sourceName}</span>
          <ArrowRightIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="min-w-0 truncate font-semibold text-foreground">{targetName}</span>
        </div>
        <p className="truncate font-mono text-xs text-muted-foreground">
          {rule.sourceId} → {rule.targetId}
        </p>
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
          <Badge variant={rule.mode === 'webhook' ? 'default' : 'secondary'}>
            {rule.mode === 'webhook' ? 'Webhook' : 'Normal'}
          </Badge>
          {startedAt && <span>Started {startedAt}</span>}
          {!running && (
            <Badge variant="outline" className="text-muted-foreground">
              Paused
            </Badge>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center justify-between gap-2 sm:justify-end">
        <div className="flex items-center gap-1.5">
          <Switch
            id={`mirror-toggle-${rule.sourceId}`}
            checked={running}
            disabled={busy}
            onCheckedChange={(checked) => onToggle(rule, checked)}
          />
          <Label
            htmlFor={`mirror-toggle-${rule.sourceId}`}
            className="text-xs text-muted-foreground"
          >
            {running ? 'Active' : 'Paused'}
          </Label>
        </div>

        <div className="flex items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            disabled={busy}
            aria-label={`Edit mirror ${sourceName} to ${targetName}`}
            onClick={() => onEdit(rule)}
          >
            <PencilIcon aria-hidden="true" className="size-3.5" />
          </Button>
          <ConfirmDeleteButton
            itemLabel={`${sourceName} → ${targetName}`}
            description="Messages will stop being mirrored between these channels."
            pending={busy}
            onConfirm={() => onDelete(rule)}
          />
        </div>
      </div>
    </div>
  )
}
