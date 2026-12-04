import { CopyIcon, Trash2Icon, TriangleAlertIcon } from 'lucide-react'

import type { ClonerOptions } from '@/api/cloner'
import { OptionCheckbox } from '@/components/cloner/option-checkbox'
import { Badge } from '@/components/ui/badge'

interface OptionDefinition {
  key: keyof ClonerOptions
  label: string
  description: string
}

/** Option keys supported by cloner/ServerCloner.js, in execution order. */
const OPTIONS: OptionDefinition[] = [
  {
    key: 'deleteRoles',
    label: 'Delete existing roles',
    description: 'Removes every deletable role on the target before cloning.',
  },
  {
    key: 'deleteChannels',
    label: 'Delete existing channels',
    description: 'Removes every channel on the target before cloning.',
  },
  {
    key: 'deleteEmojis',
    label: 'Delete existing emojis',
    description: 'Removes every deletable emoji on the target before cloning.',
  },
  {
    key: 'cloneRoles',
    label: 'Clone roles',
    description: 'Recreates source roles with color, permissions and flags.',
  },
  {
    key: 'cloneChannels',
    label: 'Clone channels & categories',
    description: 'Recreates categories, text and voice channels with overwrites.',
  },
  {
    key: 'cloneEmojis',
    label: 'Clone emojis',
    description: 'Uploads every source emoji to the target (slower, rate limited).',
  },
  {
    key: 'updateInfo',
    label: 'Copy server name & icon',
    description: 'Applies the source server name and icon to the target.',
  },
]

interface ClonerOptionsListProps {
  options: ClonerOptions
  onChange: (options: ClonerOptions) => void
  disabled?: boolean
}

const DELETE_WITHOUT_CLONE_WARNINGS: Array<{
  deleteKey: keyof ClonerOptions
  cloneKey: keyof ClonerOptions
  label: string
}> = [
  {
    deleteKey: 'deleteRoles',
    cloneKey: 'cloneRoles',
    label: 'Deletes target roles without cloning replacements',
  },
  {
    deleteKey: 'deleteChannels',
    cloneKey: 'cloneChannels',
    label: 'Deletes target channels without cloning replacements',
  },
  {
    deleteKey: 'deleteEmojis',
    cloneKey: 'cloneEmojis',
    label: 'Deletes target emojis without cloning replacements',
  },
]

/** Checkbox list of everything the clone run may do, grouped by phase. */
export function ClonerOptionsList({ options, onChange, disabled = false }: ClonerOptionsListProps) {
  const mismatchWarnings = DELETE_WITHOUT_CLONE_WARNINGS.filter(
    ({ deleteKey, cloneKey }) => options[deleteKey] && !options[cloneKey],
  )

  return (
    <fieldset className="space-y-4" disabled={disabled}>
      <legend className="text-xs font-semibold text-foreground">
        What should be cloned?
      </legend>

      <div className="space-y-3 rounded-[3px] border border-destructive/40 bg-destructive/10 p-4">
        <p className="flex items-center gap-1.5 text-xs font-semibold text-destructive">
          <Trash2Icon aria-hidden="true" className="size-3.5" />
          Cleanup — deletes content on the target
        </p>
        <div className="grid gap-2 sm:grid-cols-2" aria-label="Deletion options">
          {OPTIONS.filter((option) => option.key.startsWith('delete')).map((option) => (
            <OptionCheckbox
              key={option.key}
              label={option.label}
              description={option.description}
              checked={options[option.key]}
              disabled={disabled}
              onCheckedChange={(checked) => onChange({ ...options, [option.key]: checked })}
            />
          ))}
        </div>
        {mismatchWarnings.length > 0 && (
          <div className="flex flex-wrap gap-2 pt-1" role="status" aria-live="polite">
            {mismatchWarnings.map((warning) => (
              <Badge
                key={warning.deleteKey}
                variant="outline"
                className="border-warning/40 bg-warning/15 text-warning-text"
              >
                <TriangleAlertIcon aria-hidden="true" className="size-3.5 shrink-0" />
                {warning.label}
              </Badge>
            ))}
          </div>
        )}
      </div>

      <div>
        <p className="mb-2 flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
          <CopyIcon aria-hidden="true" className="size-3.5" />
          Copy — creates content from the source
        </p>
        <div className="grid gap-2 sm:grid-cols-2" aria-label="Cloning options">
          {OPTIONS.filter((option) => !option.key.startsWith('delete')).map((option) => (
            <OptionCheckbox
              key={option.key}
              label={option.label}
              description={option.description}
              checked={options[option.key]}
              disabled={disabled}
              onCheckedChange={(checked) => onChange({ ...options, [option.key]: checked })}
            />
          ))}
        </div>
      </div>
    </fieldset>
  )
}
