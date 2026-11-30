import { useFormContext } from 'react-hook-form'

import { Badge } from '@/components/ui/badge'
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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'

import { GAME_SPOOF_PRESETS, SPOOF_TYPES, type RpcFormValues } from './rpc-types'

/** Application ID overrides (Crunchyroll / PS5) and native game spoofing. */
export function RpcSpoofFields() {
  const { control, watch } = useFormContext<RpcFormValues>()
  const gameSpoofing = watch('gameSpoofing')

  return (
    <Card>
      <CardHeader>
        <CardTitle>Spoofing</CardTitle>
        <CardDescription>Override how the activity is attributed.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <section aria-label="App spoofing" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              App spoofing
            </p>
            {gameSpoofing && (
              <Badge variant="outline" className="border-warning/60 bg-warning/10 text-warning">
                Overridden by Game Spoofing
              </Badge>
            )}
          </div>
          <FormField
            control={control}
            name="spoofEnabled"
            render={({ field }) => (
              <FormItem className="flex flex-row items-center justify-between rounded-lg border p-3">
                <div className="space-y-0.5">
                  <FormLabel className="text-[13px]">App spoofing</FormLabel>
                  <FormDescription>
                    Replaces the application ID with an official one so the badge shows Crunchyroll or PS5.
                  </FormDescription>
                </div>
                <FormControl>
                  <Switch
                    checked={field.value}
                    onCheckedChange={field.onChange}
                    aria-label="Enable app spoofing"
                    disabled={gameSpoofing}
                  />
                </FormControl>
              </FormItem>
            )}
          />

          <FormField
            control={control}
            name="spoofType"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-[13px]">Platform</FormLabel>
                <Select
                  onValueChange={field.onChange}
                  value={field.value}
                  disabled={!watch('spoofEnabled') || gameSpoofing}
                >
                  <FormControl>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Select platform" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {SPOOF_TYPES.map((type) => (
                      <SelectItem key={type.value} value={type.value}>
                        {type.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {gameSpoofing && (
                  <p className="text-xs text-warning">
                    Overridden by Game Spoofing — disable Game Spoofing below to configure App Spoofing.
                  </p>
                )}
                <FormMessage />
              </FormItem>
            )}
          />
        </section>

        <Separator />

        <section aria-label="Game spoofing" className="space-y-4">
          <p className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
            Game spoofing
          </p>
          <FormField
            control={control}
            name="gameSpoofing"
            render={({ field }) => (
              <FormItem className="flex flex-row items-center justify-between rounded-lg border p-3">
                <div className="space-y-0.5">
                  <FormLabel className="text-[13px]">Game spoofing</FormLabel>
                  <FormDescription>
                    Shows a native rich presence for a popular game. Overrides name, details, assets and buttons.
                  </FormDescription>
                </div>
                <FormControl>
                  <Switch checked={field.value} onCheckedChange={field.onChange} aria-label="Enable game spoofing" />
                </FormControl>
              </FormItem>
            )}
          />

          <FormField
            control={control}
            name="selectedGame"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-[13px]">Game</FormLabel>
                <Select onValueChange={field.onChange} value={field.value} disabled={!gameSpoofing}>
                  <FormControl>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Select game" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {GAME_SPOOF_PRESETS.map((game) => (
                      <SelectItem key={game.value} value={game.value}>
                        {game.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />
        </section>
      </CardContent>
    </Card>
  )
}
