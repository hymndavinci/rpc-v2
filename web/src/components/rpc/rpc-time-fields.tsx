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
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'

import { END_UNITS, START_UNITS, type RpcFormValues } from './rpc-types'

/** Elapsed-time offsets and the Spotify-style progress bar toggle. */
export function RpcTimeFields() {
  const { control, watch } = useFormContext<RpcFormValues>()
  const progressEnabled = watch('enableProgressBar')

  return (
    <Card className="gap-0 overflow-hidden p-0">
      <CardHeader className="border-b border-separator bg-secondary/50 px-4 py-3">
        <CardTitle>Timing</CardTitle>
        <CardDescription>Elapsed timestamps and the optional progress bar.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4 p-4">
        <FormField
          control={control}
          name="enableProgressBar"
          render={({ field }) => (
            <FormItem className="flex flex-row items-center justify-between gap-3 rounded-[3px] border border-separator bg-secondary/40 p-3.5 shadow-none">
              <div className="space-y-0.5">
                <FormLabel className="text-[13px] font-semibold">Progress bar</FormLabel>
                <FormDescription>Spotify-like position and duration bar.</FormDescription>
              </div>
              <FormControl>
                <Switch checked={field.value} onCheckedChange={field.onChange} aria-label="Enable progress bar" />
              </FormControl>
            </FormItem>
          )}
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            control={control}
            name="startTimeValue"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-[13px] font-semibold">
                  {progressEnabled ? 'Position (elapsed)' : 'Start time from now'}
                </FormLabel>
                <FormControl>
                  <Input
                    type="number"
                    min={0}
                    placeholder="e.g. 5"
                    className="font-mono text-xs tabular-nums"
                    {...field}
                    value={field.value ?? ''}
                  />
                </FormControl>
                <FormMessage />
              </FormItem>
            )}
          />
          <FormField
            control={control}
            name="startUnit"
            render={({ field }) => (
              <FormItem>
                <FormLabel className="text-[13px] font-semibold">Unit</FormLabel>
                <Select onValueChange={field.onChange} value={field.value}>
                  <FormControl>
                    <SelectTrigger className="w-full">
                      <SelectValue placeholder="Select unit" />
                    </SelectTrigger>
                  </FormControl>
                  <SelectContent>
                    {START_UNITS.map((unit) => (
                      <SelectItem key={unit.value} value={unit.value}>
                        {unit.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <FormMessage />
              </FormItem>
            )}
          />
        </div>

        {progressEnabled && (
          <div className="grid gap-4 rounded-[3px] border border-separator bg-secondary/40 p-3.5 sm:grid-cols-2">
            <FormField
              control={control}
              name="endTimeValue"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-[13px] font-semibold">Total duration (end time)</FormLabel>
                  <FormControl>
                    <Input
                      type="number"
                      min={0}
                      placeholder="e.g. 210"
                      className="font-mono text-xs tabular-nums"
                      {...field}
                      value={field.value ?? ''}
                    />
                  </FormControl>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={control}
              name="endUnit"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="text-[13px] font-semibold">Unit</FormLabel>
                  <Select onValueChange={field.onChange} value={field.value}>
                    <FormControl>
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Select unit" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      {END_UNITS.map((unit) => (
                        <SelectItem key={unit.value} value={unit.value}>
                          {unit.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
          </div>
        )}
      </CardContent>
    </Card>
  )
}
