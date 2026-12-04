import { Checkbox, Description, Label } from '@heroui/react'

import { cn } from '@/lib/utils'

interface OptionCheckboxProps {
  label: string
  description?: string
  checked: boolean
  onCheckedChange: (checked: boolean) => void
  disabled?: boolean
}

/**
 * Styled HeroUI checkbox row. Lives here instead of `components/ui` so the
 * shared UI kit stays untouched by page-specific work.
 *
 * Layout follows HeroUI v3's own structure: Checkbox.Content holds the
 * control + label row, Description is a sibling of Content (indented to
 * align under the label by the checkbox styles).
 */
export function OptionCheckbox({
  label,
  description,
  checked,
  onCheckedChange,
  disabled = false,
}: OptionCheckboxProps) {
  return (
    <Checkbox
      isSelected={checked}
      onChange={onCheckedChange}
      isDisabled={disabled}
      className={cn(
        'rounded-[3px] border p-3 text-sm transition-colors',
        checked
          ? 'border-border bg-secondary'
          : 'border-separator bg-card hover:bg-secondary/40',
      )}
    >
      <Checkbox.Content>
        <Checkbox.Control>
          <Checkbox.Indicator />
        </Checkbox.Control>
        <Label>{label}</Label>
      </Checkbox.Content>
      {description && <Description>{description}</Description>}
    </Checkbox>
  )
}
