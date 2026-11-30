import { useId } from 'react'

import type { WelcomeType } from '@/api/welcomer'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'

const HEX_COLOR_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/

/** Clamps arbitrary stored colors to a 6-digit `#rrggbb` value an `<input type="color">` accepts. */
export function normalizeHexColor(value: string | undefined, fallback = '#ffffff'): string {
  if (!value) return fallback
  const trimmed = value.trim()
  const withHash = trimmed.startsWith('#') ? trimmed : `#${trimmed}`
  if (!HEX_COLOR_PATTERN.test(withHash)) return fallback
  if (withHash.length === 4) {
    const [, r, g, b] = withHash
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase()
  }
  return withHash.toLowerCase()
}

const PLACEHOLDER_TOKENS = ['{user}', '{server}', '{count}']

export function PlaceholderHints({ mode }: { mode: WelcomeType }) {
  return (
    <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
      <span>Placeholders:</span>
      {PLACEHOLDER_TOKENS.map((token) => (
        <Badge key={token} variant="secondary" className="font-mono font-normal">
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
          className="h-9 w-12 cursor-pointer p-1"
          value={normalizeHexColor(value)}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
        />
        <span className="font-mono text-xs text-muted-foreground">
          {normalizeHexColor(value).toUpperCase()}
        </span>
      </div>
    </div>
  )
}
