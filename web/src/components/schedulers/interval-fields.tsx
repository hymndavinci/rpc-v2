import { useId } from 'react'

import type { IntervalUnit } from '@/api/schedulers'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

const UNIT_OPTIONS: Array<{ value: IntervalUnit; label: string }> = [
  { value: 'second', label: 'Seconds' },
  { value: 'minute', label: 'Minutes' },
  { value: 'hour', label: 'Hours' },
  { value: 'day', label: 'Days' },
]

interface IntervalFieldsProps {
  value: string
  unit: IntervalUnit
  onValueChange: (value: string) => void
  onUnitChange: (unit: IntervalUnit) => void
  disabled?: boolean
}

/** Interval amount + unit pair matching the auto-msg API units. */
export function IntervalFields({
  value,
  unit,
  onValueChange,
  onUnitChange,
  disabled = false,
}: IntervalFieldsProps) {
  const amountId = useId()
  const unitId = useId()

  return (
    <div className="grid w-full grid-cols-2 gap-3">
      <div>
        <Label htmlFor={amountId}>Every</Label>
        <Input
          id={amountId}
          className="mt-1.5"
          type="number"
          min={1}
          step={1}
          placeholder="e.g. 10"
          inputMode="numeric"
          autoComplete="off"
          value={value}
          disabled={disabled}
          onChange={(event) => onValueChange(event.target.value)}
        />
      </div>
      <div>
        <Label htmlFor={unitId}>Unit</Label>
        <Select
          value={unit}
          onValueChange={(next) => onUnitChange(next as IntervalUnit)}
          disabled={disabled}
        >
          <SelectTrigger id={unitId} className="mt-1.5 w-full" aria-label="Interval unit">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {UNIT_OPTIONS.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  )
}
