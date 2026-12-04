import * as React from 'react'
import { Slider as HeroSlider } from '@heroui/react'

import { cn } from '@/lib/utils'

/*
 * shadcn-compatible Slider backed by HeroUI v3 Slider (React Aria).
 * Radix value is always number[]; React Aria accepts number | number[].
 * onValueChange -> onChange, onValueCommit -> onChangeEnd (both wrapped to
 * always deliver number[]).
 */

function Slider({
  className,
  defaultValue,
  value,
  min = 0,
  max = 100,
  onValueChange,
  onValueCommit,
  disabled,
  ...props
}: Omit<React.ComponentProps<'div'>, 'defaultValue' | 'onChange'> & {
  defaultValue?: number[]
  value?: number[]
  min?: number
  max?: number
  step?: number
  onValueChange?: (value: number[]) => void
  onValueCommit?: (value: number[]) => void
  disabled?: boolean
}) {
  const _values = React.useMemo(
    () =>
      Array.isArray(value)
        ? value
        : Array.isArray(defaultValue)
          ? defaultValue
          : [min, max],
    [value, defaultValue, min, max],
  )

  const toArray = (v: number | number[]) => (Array.isArray(v) ? v : [v])

  return (
    <HeroSlider
      value={value}
      defaultValue={defaultValue}
      minValue={min}
      maxValue={max}
      onChange={onValueChange ? (v) => onValueChange(toArray(v)) : undefined}
      onChangeEnd={onValueCommit ? (v) => onValueCommit(toArray(v)) : undefined}
      isDisabled={disabled}
      className={cn('w-full', className)}
      {...props}
    >
      <HeroSlider.Track className="h-2 rounded-[2px] border border-border bg-secondary">
        <HeroSlider.Fill className="rounded-[2px] bg-info" />
        {_values.map((_, index) => (
          <HeroSlider.Thumb
            key={index}
            index={index}
            className="rounded-[2px] bg-card after:rounded-[2px] after:border after:border-foreground after:bg-card after:shadow-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring data-[focus-visible=true]:outline-2 data-[focus-visible=true]:outline-offset-2 data-[focus-visible=true]:outline-ring"
          />
        ))}
      </HeroSlider.Track>
    </HeroSlider>
  )
}

export { Slider }
