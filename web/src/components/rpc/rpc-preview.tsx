import { useEffect, useId, useState } from 'react'
import { Gamepad2Icon, Link2Icon, TriangleAlertIcon } from 'lucide-react'
import { useFormContext, useWatch } from 'react-hook-form'

import { Badge } from '@/components/ui/badge'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Progress } from '@/components/ui/progress'
import { Switch } from '@/components/ui/switch'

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
  username: 'hymn_user',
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
        className={`${className} flex items-center justify-center border border-dashed border-destructive/50 bg-destructive/10`}
      >
        <TriangleAlertIcon aria-hidden="true" className="size-4 text-muted-foreground" />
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

  const name = gameSpoofing ? gameSpoofLabel(values.selectedGame ?? 'none') : formatText(values.name || 'Hymn+')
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
    <Card>
      <CardHeader>
        <CardTitle>Discord preview</CardTitle>
        <CardDescription>Live view of the form values.</CardDescription>
        <CardAction>
          <Badge variant={enabled ? 'default' : 'secondary'}>
            {enabled ? 'Live' : 'Draft · RPC off'}
          </Badge>
        </CardAction>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
          <label htmlFor={sampleToggleId} className="cursor-pointer select-none">
            Sample placeholders
          </label>
          <Switch
            id={sampleToggleId}
            checked={samplePlaceholders}
            onCheckedChange={setSamplePlaceholders}
            aria-label="Preview with sample placeholders"
          />
        </div>

        <div
          className={
            enabled
              ? 'rounded-lg border bg-default/40 p-4 transition-opacity'
              : 'rounded-lg border border-dashed bg-default/30 p-4 opacity-60 transition-opacity'
          }
          aria-label="Presence preview"
        >
          <p className="text-xs font-semibold tracking-wide text-muted-foreground uppercase">{header}</p>
          <div className="mt-3 flex items-start gap-3">
            <div className="relative size-14 shrink-0">
              {isHttpUrl(largeImage) ? (
                <RpcPreviewImage
                  src={largeImage}
                  title={largeText || undefined}
                  className="size-14 rounded-md object-cover"
                />
              ) : (
                <div
                  title={largeText || undefined}
                  className="flex size-14 items-center justify-center rounded-md border bg-background"
                >
                  <Gamepad2Icon aria-hidden="true" className="size-5 text-muted-foreground" />
                </div>
              )}
              {isHttpUrl(smallImage) && (
                <RpcPreviewImage
                  src={smallImage}
                  title={smallText || undefined}
                  className="absolute -right-1.5 -bottom-1.5 size-5 rounded-full border-2 border-card object-cover"
                />
              )}
            </div>
            <div className="min-w-0">
              <p className="truncate text-sm font-semibold">{name}</p>
              {details && <p className="truncate text-[13px]">{details}</p>}
              {state && <p className="truncate text-[13px] text-muted-foreground">{state}</p>}
              {startOffsetMs > 0 && (
                <p className="mt-1 text-xs text-muted-foreground">{formatClock(elapsedSeconds)} elapsed</p>
              )}
            </div>
          </div>

          {(isPinterestPageUrl(largeImage) || isPinterestPageUrl(smallImage)) && (
            <p className="mt-2 flex items-start gap-2 rounded-md bg-warning/10 p-2 text-xs text-warning">
              <TriangleAlertIcon aria-hidden="true" className="mt-1 size-3 shrink-0" />
              <span>Pinterest page link detected — {DIRECT_IMAGE_HINT}</span>
            </p>
          )}

          {showProgress && (
            <div className="mt-3">
              <Progress value={Math.min(100, (elapsedSeconds * 1000 * 100) / endOffsetMs)} aria-label="Progress bar preview" />
              <div className="mt-1 flex justify-between font-mono text-xs text-muted-foreground">
                <span>{formatClock(elapsedSeconds)}</span>
                <span>{formatClock(Math.floor(endOffsetMs / 1000))}</span>
              </div>
            </div>
          )}

          {buttons.length > 0 && (
            <div className="mt-3 grid gap-2">
              {buttons.map((button) => (
                <div
                  key={`${button.label}-${button.url}`}
                  className="flex items-center justify-center gap-2 rounded-md border bg-background px-3 py-2 text-[13px]"
                >
                  <Link2Icon aria-hidden="true" className="size-3.5 text-muted-foreground" />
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
