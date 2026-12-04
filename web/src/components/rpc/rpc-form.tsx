import { useRef, useState } from 'react'
import { CheckIcon, ChevronDownIcon } from 'lucide-react'
import { useFormContext } from 'react-hook-form'

import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  FormControl,
  FormDescription,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'

import { ACTIVITY_TYPES, type RpcFormValues } from './rpc-types'

type TextFieldName = 'name' | 'details' | 'state'

const PLACEHOLDER_TAGS = [
  'ping',
  'latency',
  'uptime',
  'wib',
  'wib_full',
  'wib_date',
  'day',
  'short_date',
  'time',
  'seconds',
  'date',
  'worker_status',
  'worker_ms',
  'memory',
  'ram',
  'guilds',
  'users',
  'index',
  'username',
] as const

function PlaceholderChip({
  tag,
  onSelect,
}: {
  tag: string
  onSelect: (token: string) => Promise<boolean>
}) {
  const [done, setDone] = useState(false)
  const token = `{${tag}}`

  const handleClick = async () => {
    const ok = await onSelect(token)
    if (ok) {
      setDone(true)
      window.setTimeout(() => setDone(false), 1200)
    }
  }

  return (
    <Button
      type="button"
      variant="outline"
      className="h-7 gap-1 rounded-[3px] border border-border bg-card px-2 font-mono text-xs font-medium text-foreground shadow-none hover:border-primary hover:bg-primary hover:text-primary-foreground"
      aria-label={`Insert or copy placeholder ${token}`}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => void handleClick()}
    >
      {done ? <CheckIcon aria-hidden="true" className="size-3" /> : null}
      {token}
    </Button>
  )
}

/** Core presence fields: enable switch, activity type, name, app id, details, state. */
export function RpcFormFields() {
  const { control, getValues, setValue } = useFormContext<RpcFormValues>()
  const lastFocusedRef = useRef<{ field: TextFieldName; element: HTMLInputElement } | null>(null)

  const handleInsertOrCopy = async (token: string): Promise<boolean> => {
    const target = lastFocusedRef.current
    if (target && target.element.isConnected) {
      const current = getValues(target.field) ?? ''
      const start = target.element.selectionStart ?? current.length
      const end = target.element.selectionEnd ?? current.length
      const next = `${current.slice(0, start)}${token}${current.slice(end)}`
      setValue(target.field, next, { shouldDirty: true })
      const caret = start + token.length
      window.requestAnimationFrame(() => {
        target.element.focus()
        target.element.setSelectionRange(caret, caret)
      })
      return true
    }

    try {
      await navigator.clipboard.writeText(token)
      return true
    } catch {
      return false
    }
  }

  return (
    <Card className="gap-0 overflow-hidden p-0">
      <CardHeader className="border-b border-separator bg-secondary/50 px-4 py-3">
        <CardTitle>Presence</CardTitle>
        <CardDescription>Main activity shown on the Discord profile.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 p-4">
        <FormField
          control={control}
          name="enabled"
          render={({ field }) => (
            <FormItem className="flex flex-row items-center justify-between gap-3 rounded-[3px] border border-separator bg-secondary/40 p-3.5 shadow-none">
              <div className="space-y-0.5">
                <FormLabel className="text-[13px] font-semibold">Enable Rich Presence</FormLabel>
                <FormDescription>Applies this custom activity to the account.</FormDescription>
              </div>
              <FormControl>
                <Switch checked={field.value} onCheckedChange={field.onChange} aria-label="Enable rich presence" />
              </FormControl>
            </FormItem>
          )}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            control={control}
            name="type"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-[13px] font-semibold">Activity type</FormLabel>
                <Select onValueChange={field.onChange} value={field.value}>
                  <FormControl>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Select type" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {ACTIVITY_TYPES.map((option) => (
                      <SelectItem key={option.value} value={option.value}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={control}
            name="name"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-[13px] font-semibold">Name (top line)</FormLabel>
                <FormControl>
                  <Input
                    placeholder="bunnyjellycat / {username}"
                    {...field}
                    value={field.value ?? ''}
                    onFocus={(event) => {
                      lastFocusedRef.current = { field: 'name', element: event.currentTarget }
                    }}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        <FormField
          control={control}
          name="applicationId"
          render={({ field }) => (
            <FormItem>
              <FormLabel className="text-[13px] font-semibold">Application ID (optional)</FormLabel>
              <FormControl>
                <Input
                  inputMode="numeric"
                  placeholder="Defaults to the account user ID"
                  className="font-mono text-xs"
                  {...field}
                  value={field.value ?? ''}
                />
              </FormControl>
            </FormItem>
          )}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            control={control}
            name="details"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-[13px] font-semibold">Details (second line)</FormLabel>
                <FormControl>
                  <Input
                    placeholder="Worker {worker_status} / {worker_ms}"
                    {...field}
                    value={field.value ?? ''}
                    onFocus={(event) => {
                      lastFocusedRef.current = { field: 'details', element: event.currentTarget }
                    }}
                  />
                </FormControl>
              </FormItem>
            )}
          />

          <FormField
            control={control}
            name="state"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-[13px] font-semibold">State (third line)</FormLabel>
                <FormControl>
                  <Input
                    placeholder="{wib} WIB · Ping {latency}"
                    {...field}
                    value={field.value ?? ''}
                    onFocus={(event) => {
                      lastFocusedRef.current = { field: 'state', element: event.currentTarget }
                    }}
                  />
                </FormControl>
              </FormItem>
            )}
          />
        </div>

        <details className="group rounded-[3px] border border-separator bg-secondary/40 p-3">
          <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-[3px] text-xs font-semibold text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
            <span className="flex items-center gap-1.5">
              <ChevronDownIcon
                aria-hidden="true"
                className="size-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
              />
              Dynamic placeholders
            </span>
            <span className="text-xs font-normal text-muted-foreground group-open:hidden">
              Click to expand · refreshes every 30s
            </span>
          </summary>
          <p className="mt-2.5 text-xs text-muted-foreground">
            Click a chip to insert into the last focused text field (or copy to clipboard).
          </p>
          <div className="mt-2.5 flex flex-wrap gap-1.5" role="list" aria-label="Dynamic placeholders">
            {PLACEHOLDER_TAGS.map((tag) => (
              <span key={tag} role="listitem">
                <PlaceholderChip tag={tag} onSelect={handleInsertOrCopy} />
              </span>
            ))}
          </div>
        </details>
      </CardContent>
    </Card>
  )
}
