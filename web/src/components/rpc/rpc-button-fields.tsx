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
    <Card>
      <CardHeader>
        <CardTitle>Buttons</CardTitle>
        <CardDescription>
          Up to two links under the presence. A button needs both a label and an https:// URL.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          {BUTTON_SLOTS.map((group) => {
            const hint = buttonValidationHint(
              buttonValues[group.textName],
              buttonValues[group.urlName],
            )
            return (
              <div key={group.slot} className="space-y-3 rounded-lg border p-3">
                <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                  {group.slot}
                </p>
                {group.fields.map((config) => (
                  <FormField
                    key={config.name}
                    control={control}
                    name={config.name}
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-[13px]">{config.label}</FormLabel>
                        <FormControl>
                          <Input
                            type={config.type}
                            placeholder={config.placeholder}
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
                  <p role="status" className="text-xs text-warning">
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
