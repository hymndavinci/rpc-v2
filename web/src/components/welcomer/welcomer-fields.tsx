import { useId } from 'react'

import type { WelcomeType } from '@/api/welcomer'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { normalizeHexColor } from './welcomer-color'

const PLACEHOLDER_TOKENS = ['{user}', '{server}', '{count}']

export function PlaceholderHints({ mode }: { mode: WelcomeType }) {
  return (
    <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <span>Placeholders:</span>
      {PLACEHOLDER_TOKENS.map((token) => (
        <Badge key={token} variant="secondary" className="font-mono font-bold">
          {token}
        </Badge>
      ))}
      <span>{mode === 'text' ? '{user} pings the member.' : 'New lines become card rows.'}</span>
    </p>
  )
}

interface WelcomeTypeTabsProps {
  value: WelcomeType
  onValueChange: (value: WelcomeType) => void
  disabled?: boolean
}

/** Text vs image-card toggle for the greeting style. */
export function WelcomeTypeTabs({ value, onValueChange, disabled }: WelcomeTypeTabsProps) {
  return (
    <Tabs value={value} onValueChange={(next) => onValueChange(next as WelcomeType)}>
      <TabsList>
        <TabsTrigger value="text" disabled={disabled}>
          Text
        </TabsTrigger>
        <TabsTrigger value="card" disabled={disabled}>
          Card
        </TabsTrigger>
      </TabsList>
    </Tabs>
  )
}

interface WelcomeMessageFieldProps {
  mode: WelcomeType
  value: string
  onChange: (value: string) => void
  disabled?: boolean
}

/** Textarea for the active greeting mode plus its placeholder hints. */
export function WelcomeMessageField({ mode, value, onChange, disabled }: WelcomeMessageFieldProps) {
  const id = useId()
  return (
    <div className="space-y-2">
      <Label htmlFor={id} className="text-[13px]">{mode === 'text' ? 'Text message' : 'Card message'}</Label>
      <Textarea
        id={id}
        rows={mode === 'text' ? 3 : 4}
        value={value}
        disabled={disabled}
        placeholder={
          mode === 'text'
            ? 'hey {user} welcome to the {server} you are {count} member'
            : 'WELCOME TO {server}\n{user}\nMember #{count}'
        }
        onChange={(event) => onChange(event.target.value)}
      />
      <PlaceholderHints mode={mode} />
    </div>
  )
}

interface TextColorFieldProps {
  value: string
  onChange: (value: string) => void
  disabled?: boolean
}

/** Color picker used for the username line on welcome cards. */
export function TextColorField({ value, onChange, disabled }: TextColorFieldProps) {
  const id = useId()
  return (
    <div className="space-y-2">
      <Label htmlFor={id} className="text-[13px]">Username color</Label>
      <div className="flex items-center gap-2">
        <Input
          id={id}
          type="color"
          aria-label="Username color"
          className="h-9 w-12 cursor-pointer rounded-[3px] border border-input bg-card p-1"
          value={normalizeHexColor(value)}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        />
        <span className="rounded-[3px] border border-separator bg-secondary px-2 py-1 font-mono text-xs font-medium text-foreground tabular-nums">
          {normalizeHexColor(value).toUpperCase()}
        </span>
      </div>
    </div>
  )
}
