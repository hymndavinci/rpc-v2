import { useFormContext } from 'react-hook-form'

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
import { StatusPill } from '@/components/ui/status-badge'
import { Switch } from '@/components/ui/switch'

import { GAME_SPOOF_PRESETS, SPOOF_TYPES, type RpcFormValues } from './rpc-types'

/** Application ID overrides (Crunchyroll / PS5) and native game spoofing. */
export function RpcSpoofFields() {
  const { control, watch } = useFormContext<RpcFormValues>()
  const gameSpoofing = watch('gameSpoofing')

  return (
    <Card className="gap-0 overflow-hidden p-0">
      <CardHeader className="border-b border-separator bg-secondary/50 px-4 py-3">
        <CardTitle>Spoofing</CardTitle>
        <CardDescription>
          Make Discord attribute your activity to an official platform or native game title instead of a custom app.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 p-4">
        <section aria-label="App spoofing" className="space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5">
              <p className="text-xs font-semibold text-foreground">App spoofing</p>
              <p className="text-xs text-muted-foreground">
                Displays an official Crunchyroll or PlayStation 5 platform icon while keeping your custom text.
              </p>
            </div>
            {gameSpoofing && (
              <StatusPill tone="idle" label="Overridden by Game Spoofing" />
            )}
          </div>
          <FormField
            control={control}
            name="spoofEnabled"
            render={({ field }) => (
              <FormItem className="flex flex-row items-center justify-between gap-3 rounded-[3px] border border-separator bg-secondary/40 p-3.5 shadow-none">
                <div className="space-y-0.5">
                  <FormLabel className="text-[13px] font-semibold">Enable app spoofing</FormLabel>
                  <FormDescription>
                    Replaces the application ID with an official platform ID.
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
                <FormLabel className="text-[13px] font-semibold">Platform</FormLabel>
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
                  <p className="rounded-[3px] border border-warning/40 bg-warning/10 px-2.5 py-1.5 text-xs font-medium text-foreground">
                    Overridden by Game Spoofing — disable Game Spoofing below to configure App Spoofing.
                  </p>
                )}
                <FormMessage />
              </FormItem>
            )}
          />
        </section>

        <Separator className="bg-separator" />

        <section aria-label="Game spoofing" className="space-y-3.5">
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-foreground">Game spoofing (Native Spoof)</p>
            <p className="text-xs text-muted-foreground">
              Imitates playing a real game natively on Discord; this overrides your custom name, details, images, and buttons.
            </p>
          </div>
          <FormField
            control={control}
            name="gameSpoofing"
            render={({ field }) => (
              <FormItem className="flex flex-row items-center justify-between gap-3 rounded-[3px] border border-separator bg-secondary/40 p-3.5 shadow-none">
                <div className="space-y-0.5">
                  <FormLabel className="text-[13px] font-semibold">Enable game spoofing</FormLabel>
                  <FormDescription>
                    Shows a native rich presence for the selected game preset.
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
                <FormLabel className="text-[13px] font-semibold">Game</FormLabel>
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
