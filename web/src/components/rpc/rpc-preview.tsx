import { useEffect, useId, useState } from 'react'
import { ClockIcon, Gamepad2Icon, Link2Icon, RadioIcon, TriangleAlertIcon } from 'lucide-react'
import { useFormContext, useWatch } from 'react-hook-form'

import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { StatusPill } from '@/components/ui/status-badge'
import { Switch } from '@/components/ui/switch'
import { cn } from '@/lib/utils'

import { DIRECT_IMAGE_HINT, IMAGE_FAILED_TITLE, isHttpUrl, isPinterestPageUrl } from './rpc-image-url'
import { gameSpoofLabel, timeUnitToMs, type RpcFormValues } from './rpc-types'

const HEADER_BY_TYPE: Record<string, string> = {
  PLAYING: 'PLAYING A GAME',
  STREAMING: 'STREAMING',
  LISTENING: 'LISTENING TO',
  WATCHING: 'WATCHING',
  COMPETING: 'COMPETING IN',
}

const SAMPLE_PLACEHOLDERS: Record<string, string> = {
  ping: '42ms',
  latency: '42ms',
  uptime: '3h 24m',
  wib: '20:15',
  wib_full: '20:15:08 WIB',
  wib_date: '30 Nov 2026',
  day: 'Monday',
  short_date: '30/11',
  time: '20:15',
  seconds: '08',
  date: '30 Nov 2026',
  worker_status: 'Online',
  worker_ms: '18ms',
  memory: '128 MB',
  ram: '128 MB',
  guilds: '42',
  users: '1,280',
  index: '1',
  username: 'bunnyjellycat',
}

function applySamplePlaceholders(value: string): string {
  return value.replace(/\{([a-z_]+)\}/gi, (match, key: string) => SAMPLE_PLACEHOLDERS[key.toLowerCase()] ?? match)
}

function formatClock(totalSeconds: number): string {
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const mmss = `${minutes}:${String(seconds).padStart(2, '0')}`
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}` : mmss
}

/** Preview image with hotlink-safe loading and an explicit failure fallback. */
function RpcPreviewImage({ src, title, className }: { src: string; title?: string; className: string }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  const failed = failedSrc === src

  if (failed) {
    return (
      <div
        role="img"
        aria-label="Image failed to load"
        title={IMAGE_FAILED_TITLE}
        className={cn(
          className,
          'flex items-center justify-center border border-dashed border-destructive bg-destructive/10',
        )}
      >
        <TriangleAlertIcon aria-hidden="true" className="size-4 text-destructive" />
      </div>
    )
  }

  return (
    <img
      src={src}
      alt=""
      aria-hidden="true"
      title={title}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setFailedSrc(src)}
      className={className}
    />
  )
}

/** Clean Discord-style representation of the presence, driven by live form values. */
export function RpcPreview() {
  const { control } = useFormContext<RpcFormValues>()
  const sampleToggleId = useId()
  const [samplePlaceholders, setSamplePlaceholders] = useState(false)
  const [mountedAt] = useState(() => Date.now())
  const [now, setNow] = useState(mountedAt)

  const values = useWatch({ control })
  const enabled = values.enabled === true
  const gameSpoofing = values.gameSpoofing === true

  const formatText = (text: string) => (samplePlaceholders ? applySamplePlaceholders(text) : text)

  const startOffsetMs = timeUnitToMs(values.startTimeValue ?? '', values.startUnit ?? 'none')
  const endOffsetMs = timeUnitToMs(values.endTimeValue ?? '', values.endUnit ?? 'minute')
  const showProgress = !gameSpoofing && values.enableProgressBar === true && endOffsetMs > 0
  const needsTick = startOffsetMs > 0 || showProgress

  useEffect(() => {
    if (!needsTick) return
    const timer = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(timer)
  }, [needsTick])

  const elapsedSeconds =
    startOffsetMs > 0 ? Math.floor(startOffsetMs / 1000) + Math.floor((now - mountedAt) / 1000) : 0

  const name = gameSpoofing ? gameSpoofLabel(values.selectedGame ?? 'none') : formatText(values.name || 'bunnyjellycat')
  const details = gameSpoofing ? 'In game' : formatText(values.details || '')
  const state = gameSpoofing ? 'Playing' : formatText(values.state || '')
  const largeImage = gameSpoofing ? '' : values.largeImage || ''
  const smallImage = gameSpoofing ? '' : values.smallImage || ''
  const largeText = gameSpoofing ? '' : formatText(values.largeText || '')
  const smallText = gameSpoofing ? '' : formatText(values.smallText || '')
  const header = gameSpoofing ? HEADER_BY_TYPE.PLAYING : (HEADER_BY_TYPE[values.type ?? ''] ?? HEADER_BY_TYPE.PLAYING)

  const buttons = gameSpoofing
    ? []
    : [
        { label: formatText(values.button1Text ?? ''), url: values.button1Url ?? '' },
        { label: formatText(values.button2Text ?? ''), url: values.button2Url ?? '' },
      ].filter((button) => button.label.trim() !== '' && isHttpUrl(button.url))

  return (
    <Card className="gap-0 overflow-hidden p-0">
      <CardHeader className="border-b border-separator bg-secondary/50 px-4 py-3">
        <CardTitle className="flex items-center gap-2 text-[15px]">
          <RadioIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
          Live preview
        </CardTitle>
        <CardAction>
          <StatusPill
            tone={enabled ? 'online' : 'offline'}
            label={enabled ? 'Live' : 'Draft · Off'}
            pulse={enabled}
          />
        </CardAction>
      </CardHeader>

      <CardContent className="space-y-3.5 p-4">
        <div className="flex items-center justify-between gap-3 rounded-[3px] border border-separator bg-secondary/40 px-3 py-2.5">
          <div className="min-w-0 space-y-0.5">
            <label
              htmlFor={sampleToggleId}
              className="block cursor-pointer text-xs font-medium text-foreground select-none"
            >
              Sample placeholders
            </label>
            <p className="text-xs text-muted-foreground">
              Supports <code className="font-mono text-foreground">{'{wib_full}'}</code>,{' '}
              <code className="font-mono text-foreground">{'{wib}'}</code>,{' '}
              <code className="font-mono text-foreground">{'{worker_ms}'}</code>, and account variables.
            </p>
          </div>
          <Switch
            id={sampleToggleId}
            checked={samplePlaceholders}
            onCheckedChange={setSamplePlaceholders}
            aria-label="Preview with sample placeholders"
          />
        </div>

        <div
          className={cn(
            'rounded-[4px] border p-4 transition-opacity',
            enabled
              ? 'border-[#2E3138] bg-[#1E1F22] text-[#F2F3F5]'
              : 'border-dashed border-border/40 bg-[#1E1F22]/85 text-[#F2F3F5] opacity-75',
          )}
          aria-label="Presence preview"
        >
          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
            <p className="text-xs font-semibold tracking-wide text-[#B5BAC1]">
              {header}
            </p>
            {gameSpoofing && (
              <span className="rounded-[3px] bg-primary px-1.5 py-0.5 text-xs font-medium text-primary-foreground">
                Native Spoof
              </span>
            )}
          </div>

          <div className="mt-3.5 flex items-start gap-3.5">
            <div className="relative size-16 shrink-0">
              {isHttpUrl(largeImage) ? (
                <RpcPreviewImage
                  src={largeImage}
                  title={largeText || undefined}
                  className="size-16 rounded-[4px] bg-[#2B2D31] object-cover"
                />
              ) : (
                <div
                  title={largeText || undefined}
                  className="flex size-16 items-center justify-center rounded-[4px] bg-[#2B2D31]"
                >
                  <Gamepad2Icon aria-hidden="true" className="size-6 text-[#B5BAC1]" />
                </div>
              )}
              {isHttpUrl(smallImage) && (
                <RpcPreviewImage
                  src={smallImage}
                  title={smallText || undefined}
                  className="absolute -right-1.5 -bottom-1.5 size-6 rounded-[3px] bg-[#2B2D31] object-cover ring-2 ring-[#1E1F22]"
                />
              )}
            </div>

            <div className="min-w-0 flex-1 space-y-0.5">
              <p className="truncate font-heading text-sm font-semibold tracking-tight text-[#F2F3F5]">
                {name}
              </p>
              {details && <p className="truncate text-[13px] text-[#DBDEE1]">{details}</p>}
              {state && <p className="truncate text-[13px] text-[#B5BAC1]">{state}</p>}
              {startOffsetMs > 0 && (
                <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-[3px] bg-white/10 px-1.5 py-0.5 font-mono text-xs font-medium text-[#DBDEE1] tabular-nums">
                  <ClockIcon aria-hidden="true" className="size-3 shrink-0" />
                  {formatClock(elapsedSeconds)} elapsed
                </p>
              )}
            </div>
          </div>

          {(isPinterestPageUrl(largeImage) || isPinterestPageUrl(smallImage)) && (
            <p className="mt-3 flex items-start gap-2 rounded-[3px] border border-warning/50 bg-warning/20 p-2.5 text-xs font-medium text-[#FDE68A]">
              <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-3.5 shrink-0" />
              <span>Pinterest page link detected — {DIRECT_IMAGE_HINT}</span>
            </p>
          )}

          {showProgress && (
            <div className="mt-3.5 space-y-1.5">
              <Progress
                value={Math.min(100, (elapsedSeconds * 1000 * 100) / endOffsetMs)}
                aria-label="Progress bar preview"
              />
              <div className="flex justify-between font-mono text-xs font-medium text-[#B5BAC1] tabular-nums">
                <span>{formatClock(elapsedSeconds)}</span>
                <span>{formatClock(Math.floor(endOffsetMs / 1000))}</span>
              </div>
            </div>
          )}

          {buttons.length > 0 && (
            <div className="mt-3.5 grid gap-2">
              {buttons.map((button) => (
                <div
                  key={`${button.label}-${button.url}`}
                  className="flex items-center justify-center gap-2 rounded-[3px] bg-[#383A40] px-3 py-2 text-xs font-medium text-[#F2F3F5]"
                >
                  <Link2Icon aria-hidden="true" className="size-3.5 shrink-0 text-[#B5BAC1]" />
                  <span className="truncate">{button.label}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
