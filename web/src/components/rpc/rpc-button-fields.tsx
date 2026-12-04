import { useFormContext, useWatch } from 'react-hook-form'

import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from '@/components/ui/form'
import { Input } from '@/components/ui/input'
import { StatusPill } from '@/components/ui/status-badge'

import { isHttpUrl } from './rpc-image-url'
import type { RpcFormValues } from './rpc-types'

const BUTTON_SLOTS = [
  {
    slot: 'Button 1',
    textName: 'button1Text',
    urlName: 'button1Url',
    fields: [
      { name: 'button1Text', label: 'Label', type: 'text', placeholder: 'Visit website' },
      { name: 'button1Url', label: 'URL', type: 'url', placeholder: 'https://…' },
    ],
  },
  {
    slot: 'Button 2',
    textName: 'button2Text',
    urlName: 'button2Url',
    fields: [
      { name: 'button2Text', label: 'Label', type: 'text', placeholder: 'Join server' },
      { name: 'button2Url', label: 'URL', type: 'url', placeholder: 'https://…' },
    ],
  },
] as const

function buttonValidationHint(label: string, url: string): string | null {
  const hasLabel = label.trim() !== ''
  const trimmedUrl = url.trim()
  const hasUrl = trimmedUrl !== ''
  const validUrl = isHttpUrl(trimmedUrl)

  if (hasLabel && !hasUrl) {
    return 'Add an http:// or https:// URL so this button is shown on Discord.'
  }
  if (hasLabel && hasUrl && !validUrl) {
    return 'URL must start with http:// or https://.'
  }
  if (!hasLabel && hasUrl) {
    return validUrl
      ? 'Add a button label so this link is shown on Discord.'
      : 'Add a label and use a valid http:// or https:// URL.'
  }
  return null
}

/** Two interactive button slots (label + URL), exactly like the RPC payload. */
export function RpcButtonFields() {
  const { control } = useFormContext<RpcFormValues>()
  const [button1Text, button1Url, button2Text, button2Url] = useWatch({
    control,
    name: ['button1Text', 'button1Url', 'button2Text', 'button2Url'],
  })
  const buttonValues: Record<
    'button1Text' | 'button1Url' | 'button2Text' | 'button2Url',
    string
  > = {
    button1Text: button1Text ?? '',
    button1Url: button1Url ?? '',
    button2Text: button2Text ?? '',
    button2Url: button2Url ?? '',
  }

  return (
    <Card className="gap-0 overflow-hidden p-0">
      <CardHeader className="border-b border-separator bg-secondary/50 px-4 py-3">
        <CardTitle>Buttons</CardTitle>
        <CardDescription>
          Up to two links under the presence. A button needs both a label and an https:// URL.
        </CardDescription>
      </CardHeader>
      <CardContent className="p-4">
        <div className="grid gap-4 sm:grid-cols-2">
          {BUTTON_SLOTS.map((group) => {
            const labelVal = buttonValues[group.textName]
            const urlVal = buttonValues[group.urlName]
            const hint = buttonValidationHint(labelVal, urlVal)
            const active = labelVal.trim() !== '' && isHttpUrl(urlVal.trim())
            return (
              <div
                key={group.slot}
                className="space-y-3 rounded-[3px] border border-separator bg-secondary/40 p-3.5 shadow-none"
              >
                <div className="flex items-center justify-between gap-2 border-b border-separator pb-2">
                  <p className="text-sm font-semibold text-foreground">{group.slot}</p>
                  <StatusPill
                    tone={active ? 'online' : 'offline'}
                    label={active ? 'Active' : 'Empty'}
                  />
                </div>
                {group.fields.map((config) => (
                  <FormField
                    key={config.name}
                    control={control}
                    name={config.name}
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-[13px] font-semibold">{config.label}</FormLabel>
                        <FormControl>
                          <Input
                            type={config.type}
                            placeholder={config.placeholder}
                            className={config.type === 'url' ? 'font-mono text-xs' : undefined}
                            {...field}
                            value={field.value ?? ''}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                ))}
                {hint && (
                  <p
                    role="status"
                    className="rounded-[3px] border border-warning/40 bg-warning/10 px-2.5 py-1.5 text-xs font-medium text-foreground"
                  >
                    {hint}
                  </p>
                )}
              </div>
            )
          })}
        </div>
      </CardContent>
    </Card>
  )
}
