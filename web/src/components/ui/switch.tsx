import { Switch as HeroSwitch } from '@heroui/react'

import { cn } from '@/lib/utils'

/*
 * shadcn-compatible Switch backed by HeroUI v3 Switch.
 * `checked` -> isSelected, `onCheckedChange` -> onChange, `disabled` ->
 * isDisabled.
 *
 * NOTE: the HeroUI Switch root is React Aria's SwitchField, a plain <div>
 * with no input and no click handling. The interactive element (visually
 * hidden <input type="checkbox"> + clickable <label>) is rendered ONLY by
 * Switch.Content (SwitchButton). Without it the switch looks fine but
 * clicking does nothing and no onChange ever fires, so Control/Thumb MUST
 * stay wrapped in <HeroSwitch.Content>.
 */

function Switch({
  className,
  size = 'default',
  checked,
  defaultChecked,
  onCheckedChange,
  disabled,
  required,
  id,
  name,
  value,
  'aria-label': ariaLabel,
  'aria-describedby': ariaDescribedBy,
  'aria-invalid': ariaInvalid,
}: {
  className?: string
  size?: 'sm' | 'default'
  checked?: boolean
  defaultChecked?: boolean
  onCheckedChange?: (checked: boolean) => void
  disabled?: boolean
  required?: boolean
  id?: string
  name?: string
  value?: string
  'aria-label'?: string
  'aria-describedby'?: string
  'aria-invalid'?: boolean | 'true' | 'false' | 'grammar' | 'spelling'
}) {
  return (
    <HeroSwitch
      id={id}
      name={name}
      value={value}
      aria-label={ariaLabel}
      aria-describedby={ariaDescribedBy}
      aria-invalid={ariaInvalid}
      isSelected={checked}
      defaultSelected={defaultChecked}
      onChange={onCheckedChange}
      isDisabled={disabled}
      isRequired={required}
      size={size === 'sm' ? 'sm' : 'md'}
      className={cn('group', className)}
    >
      <HeroSwitch.Content className="rounded-[3px] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-ring group-data-[focus-visible=true]:outline-2 group-data-[focus-visible=true]:outline-offset-2 group-data-[focus-visible=true]:outline-ring">
        <HeroSwitch.Control
          className={cn(
            'rounded-[3px] border border-input bg-secondary shadow-none transition-colors duration-150 group-data-[selected=true]:border-primary group-data-[selected=true]:bg-primary',
            size === 'sm' ? 'h-5 w-9' : 'h-6 w-11',
          )}
        >
          <HeroSwitch.Thumb className="rounded-[2px] border border-border bg-card shadow-xs group-data-[selected=true]:border-transparent group-data-[selected=true]:bg-primary-foreground dark:border-border dark:bg-muted-foreground dark:group-data-[selected=true]:border-transparent dark:group-data-[selected=true]:bg-primary-foreground" />
        </HeroSwitch.Control>
      </HeroSwitch.Content>
    </HeroSwitch>
  )
}

export { Switch }
