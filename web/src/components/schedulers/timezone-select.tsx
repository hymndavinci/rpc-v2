import { useMemo } from 'react'

import { getTimeZoneOptions } from '@/components/schedulers/timezones'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

interface TimezoneSelectProps {
  id?: string
  label?: string
  value: string
  onChange: (value: string) => void
  disabled?: boolean
}

/** IANA timezone picker backed by `Intl.supportedValuesOf('timeZone')`. */
export function TimezoneSelect({
  id,
  label = 'Timezone',
  value,
  onChange,
  disabled = false,
}: TimezoneSelectProps) {
  const options = useMemo(() => getTimeZoneOptions(), [])

  return (
    <div className="w-full">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value} onValueChange={onChange} disabled={disabled}>
        <SelectTrigger id={id} className="mt-1.5 w-full" aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent className="max-h-64">
          {options.map((zone) => (
            <SelectItem key={zone} value={zone}>
              {zone}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
