import { useRef, useState } from 'react'
import type { DragEvent, FormEvent } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from '@heroui/react'
import {
  CheckIcon,
  ChevronDownIcon,
  ChevronRightIcon,
  ClockIcon,
  FilmIcon,
  GlobeIcon,
  LoaderCircleIcon,
  PaletteIcon,
  PlayIcon,
  RadioIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SaveIcon,
  SquareIcon,
  TimerIcon,
  Trash2Icon,
  TriangleAlertIcon,
  Undo2Icon,
  UploadIcon,
  Volume2Icon,
  XCircleIcon,
} from 'lucide-react'

import { getErrorMessage } from '@/api/commands'
import { useSession } from '@/api/session'
import {
  clearStreamLogs,
  deleteStreamVideo,
  resetStreamStats,
  saveStreamConfig,
  startStream,
  stopStream,
  streamKeys,
  uploadStreamVideo,
  useStreamChannels,
  useStreamGuilds,
  useStreamStatus,
  useStreamVideos,
} from '@/api/stream'
import type {
  StreamConfig,
  StreamConfigPatch,
  StreamPreset,
  StreamRunStatus,
  StreamStatusData,
  StreamType,
} from '@/api/stream'
import { ErrorState, TableSkeleton } from '@/components/commands/list-states'
import { PageHeader } from '@/components/commands/page-header'
import { useTickingNow } from '@/components/music/use-ticking-now'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { LiveLogPanel } from '@/components/ui/live-log-panel'
import { Progress } from '@/components/ui/progress'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { useDocumentHidden } from '@/hooks/use-document-hidden'
import { useUnsavedChanges } from '@/hooks/use-unsaved-changes'
import { cn } from '@/lib/utils'

interface StreamFormState {
  guildId: string
  channelId: string
  preset: string
  streamType: StreamType
  color: string
  customInput: string
  autoReconnect: boolean
  autoStart: boolean
}

type VideoSourceMode = 'solid' | 'local' | 'url'

const DEFAULT_FORM_STATE: StreamFormState = {
  guildId: '',
  channelId: '',
  preset: 'ultra-light',
  streamType: 'go-live',
  color: '0x11111b',
  customInput: '',
  autoReconnect: true,
  autoStart: false,
}

const DEFAULT_LOCAL_VIDEO = 'data/stream-default.mp4'

const COLOR_PRESETS = [
  { value: '0x11111b', hex: '#11111b', label: 'Midnight' },
  { value: '0x0f172a', hex: '#0f172a', label: 'Slate' },
  { value: '0x18181b', hex: '#18181b', label: 'Zinc' },
  { value: '0x1e1b4b', hex: '#1e1b4b', label: 'Indigo' },
  { value: '0x052e16', hex: '#052e16', label: 'Forest' },
  { value: '0x000000', hex: '#000000', label: 'Black' },
] as const

const BADGE_MILESTONE_HOURS = [12, 24, 100, 250, 500, 1000] as const

const STREAM_URL_RE = /^(https?|rtmp|rtmps|rtsp|udp|tcp):\/\//i

function configToFormState(config: StreamConfig): StreamFormState {
  return {
    guildId: config.guildId,
    channelId: config.channelId,
    preset: config.preset,
    streamType: config.streamType,
    color: config.color,
    customInput: config.customInput,
    autoReconnect: config.autoReconnect,
    autoStart: config.autoStart,
  }
}

function formStateToPatch(form: StreamFormState): StreamConfigPatch {
  return {
    guildId: form.guildId.trim(),
    channelId: form.channelId.trim(),
    preset: form.preset,
    streamType: form.streamType,
    color: form.color.trim() || '0x11111b',
    customInput: form.customInput.trim(),
    autoReconnect: form.autoReconnect,
    autoStart: form.autoStart,
  }
}

function areFormsEqual(a: StreamFormState, b: StreamFormState): boolean {
  const pa = formStateToPatch(a)
  const pb = formStateToPatch(b)
  return (
    pa.guildId === pb.guildId &&
    pa.channelId === pb.channelId &&
    pa.preset === pb.preset &&
    pa.streamType === pb.streamType &&
    pa.color === pb.color &&
    pa.customInput === pb.customInput &&
    pa.autoReconnect === pb.autoReconnect &&
    pa.autoStart === pb.autoStart
  )
}

function inferVideoSourceMode(customInput: string): VideoSourceMode {
  const trimmed = customInput.trim()
  if (trimmed === '') return 'solid'
  if (STREAM_URL_RE.test(trimmed)) return 'url'
  return 'local'
}

function formatSessionDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  return [hours, minutes, seconds].map((part) => String(part).padStart(2, '0')).join(':')
}

function formatTotalDuration(ms: number): string {
  const totalMinutes = Math.max(0, Math.floor(ms / 60_000))
  const hours = Math.floor(totalMinutes / 60)
  const minutes = totalMinutes % 60
  return `${hours}h ${minutes}m`
}

function colorToPickerHex(raw: string): string {
  const cleaned = raw.trim().replace(/^0x/i, '').replace(/^#/, '')
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return `#${cleaned.toLowerCase()}`
  }
  if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
    const expanded = cleaned
      .split('')
      .map((ch) => `${ch}${ch}`)
      .join('')
      .toLowerCase()
    return `#${expanded}`
  }
  return '#11111b'
}

function pickerHexTo0x(hex: string): string {
  return `0x${hex.replace(/^#/, '').toLowerCase()}`
}

function formatActiveTelemetry(preset: StreamPreset | undefined, streamType: StreamType): string {
  const modeLabel = streamType === 'camera' ? 'Camera' : 'Go Live'
  if (!preset) return modeLabel
  return `${preset.width}×${preset.height} · ${preset.fps} FPS · ~${preset.bitrate} kbps · ${modeLabel}`
}

function getBadgeMilestoneProgress(totalMs: number) {
  const totalHours = Math.max(0, totalMs / 3_600_000)
  const nextTier = BADGE_MILESTONE_HOURS.find((tier) => totalHours < tier) ?? null

  if (nextTier === null) {
    return {
      percent: 100,
      label: '1000h max milestone reached',
    }
  }

  const nextIndex = BADGE_MILESTONE_HOURS.indexOf(nextTier)
  const prevTier = nextIndex > 0 ? BADGE_MILESTONE_HOURS[nextIndex - 1] : 0
  const percent = Math.min(
    100,
    Math.max(0, Math.round(((totalHours - prevTier) / (nextTier - prevTier)) * 100)),
  )
  const remainingHours = Math.max(0, nextTier - totalHours)
  const remainingText =
    remainingHours < 1
      ? `${Math.max(1, Math.ceil(remainingHours * 60))}m left`
      : `${remainingHours >= 10 ? Math.round(remainingHours) : remainingHours.toFixed(1)}h left`

  return {
    percent,
    label: `${remainingText} to ${nextTier}h tier`,
  }
}

function StatusBadge({ status }: { status: StreamRunStatus }) {
  switch (status) {
    case 'streaming':
      return (
        <span className="inline-flex items-center gap-1.5 rounded-full bg-red-600 px-2.5 py-0.5 text-xs font-semibold tracking-wider text-white uppercase">
          <span className="relative flex size-2" aria-hidden="true">
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-200 opacity-85" />
            <span className="relative inline-flex size-2 rounded-full bg-white" />
          </span>
          LIVE
        </span>
      )
    case 'connecting':
      return (
        <Badge variant="secondary">
          <LoaderCircleIcon aria-hidden="true" className="size-3 animate-spin" />
          Connecting
        </Badge>
      )
    case 'reconnecting':
      return (
        <Badge variant="secondary">
          <RefreshCwIcon aria-hidden="true" className="size-3 animate-spin" />
          Reconnecting
        </Badge>
      )
    case 'error':
      return (
        <Badge variant="destructive">
          <XCircleIcon aria-hidden="true" className="size-3" />
          Error
        </Badge>
      )
    default:
      return <Badge variant="outline">Idle</Badge>
  }
}

export function StreamPage() {
  const queryClient = useQueryClient()
  const { data: session } = useSession()
  const activeAccount = session?.status === 'authenticated' ? session.data.activeAccount : null
  const accountScope = activeAccount === null ? 'none' : String(activeAccount)
  const hidden = useDocumentHidden()

  const statusQuery = useStreamStatus(hidden, activeAccount)
  const guildsQuery = useStreamGuilds(activeAccount)
  const videosQuery = useStreamVideos()
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [uploadPercent, setUploadPercent] = useState<number | null>(null)
  const [dragActive, setDragActive] = useState(false)

  // Draft edits are scoped per activeAccount so server config hydrates cleanly on
  // initial load and account switch without clobbering edits during background polls.
  const [draft, setDraft] = useState<{ scope: string; values: StreamFormState } | null>(null)
  const [videoModeOverride, setVideoModeOverride] = useState<{
    scope: string
    mode: VideoSourceMode
  } | null>(null)
  const [manualIdsOpen, setManualIdsOpen] = useState(false)
  const [savedWhileRunning, setSavedWhileRunning] = useState<{
    scope: string
    value: boolean
  } | null>(null)

  const serverForm = statusQuery.data
    ? configToFormState(statusQuery.data.config)
    : DEFAULT_FORM_STATE
  const hasDraftForScope = draft !== null && draft.scope === accountScope
  const form = hasDraftForScope ? draft.values : serverForm
  const isDirty = !areFormsEqual(form, serverForm)
  useUnsavedChanges(isDirty)

  const sourceMode: VideoSourceMode =
    videoModeOverride && videoModeOverride.scope === accountScope
      ? videoModeOverride.mode
      : inferVideoSourceMode(form.customInput)

  const channelsQuery = useStreamChannels(activeAccount, form.guildId)

  const invalidateStatus = (targetAccount: number | null = activeAccount) =>
    queryClient.invalidateQueries({ queryKey: streamKeys.status(targetAccount) })
  const invalidateLiveSummary = () =>
    queryClient.invalidateQueries({ queryKey: ['live-summary'] })

  const statusData = statusQuery.data
  const isStreaming = statusData?.status === 'streaming'
  const isRunning = statusData?.isRunning ?? false

  const saveConfigMutation = useMutation({
    mutationFn: saveStreamConfig,
    onMutate: () => ({ targetAccount: activeAccount, wasRunning: isRunning }),
    onSuccess: async (updated, _vars, context) => {
      const targetAccount = context?.targetAccount ?? activeAccount
      const targetScope = targetAccount === null ? 'none' : String(targetAccount)
      queryClient.setQueryData(streamKeys.status(targetAccount), updated)
      setDraft((prev) => (prev && prev.scope === targetScope ? null : prev))
      setVideoModeOverride((prev) => (prev && prev.scope === targetScope ? null : prev))
      if (context?.wasRunning || updated.isRunning) {
        setSavedWhileRunning({ scope: targetScope, value: true })
      }
      await Promise.all([invalidateStatus(targetAccount), invalidateLiveSummary()])
      toast.success('Stream configuration saved')
    },
    onError: (error) =>
      toast.danger(getErrorMessage(error, 'Could not save stream configuration.')),
  })

  const startMutation = useMutation({
    mutationFn: startStream,
    onMutate: () => ({ targetAccount: activeAccount }),
    onSuccess: async (updated, _vars, context) => {
      const targetAccount = context?.targetAccount ?? activeAccount
      const targetScope = targetAccount === null ? 'none' : String(targetAccount)
      queryClient.setQueryData(streamKeys.status(targetAccount), updated)
      setDraft((prev) => (prev && prev.scope === targetScope ? null : prev))
      setVideoModeOverride((prev) => (prev && prev.scope === targetScope ? null : prev))
      setSavedWhileRunning((prev) => (prev && prev.scope === targetScope ? null : prev))
      await Promise.all([invalidateStatus(targetAccount), invalidateLiveSummary()])
      toast.success('Stream started')
    },
    onError: (error) => toast.danger(getErrorMessage(error, 'Could not start stream.')),
  })

  const stopMutation = useMutation({
    mutationFn: stopStream,
    onMutate: () => ({ targetAccount: activeAccount }),
    onSuccess: async (updated, _vars, context) => {
      const targetAccount = context?.targetAccount ?? activeAccount
      const targetScope = targetAccount === null ? 'none' : String(targetAccount)
      queryClient.setQueryData(streamKeys.status(targetAccount), updated)
      setSavedWhileRunning((prev) => (prev && prev.scope === targetScope ? null : prev))
      await Promise.all([invalidateStatus(targetAccount), invalidateLiveSummary()])
      toast.success('Stream stopped')
    },
    onError: (error) => toast.danger(getErrorMessage(error, 'Could not stop stream.')),
  })

  const saveAndRestartMutation = useMutation({
    mutationFn: async (patch: StreamConfigPatch) => {
      await saveStreamConfig(patch)
      await stopStream()
      return startStream(patch)
    },
    onMutate: () => ({ targetAccount: activeAccount }),
    onSuccess: (updated, _vars, context) => {
      const targetAccount = context?.targetAccount ?? activeAccount
      const targetScope = targetAccount === null ? 'none' : String(targetAccount)
      queryClient.setQueryData(streamKeys.status(targetAccount), updated)
      setDraft((prev) => (prev && prev.scope === targetScope ? null : prev))
      setVideoModeOverride((prev) => (prev && prev.scope === targetScope ? null : prev))
      setSavedWhileRunning((prev) => (prev && prev.scope === targetScope ? null : prev))
      toast.success('Configuration saved and stream restarted')
    },
    onError: (error) =>
      toast.danger(getErrorMessage(error, 'Could not save and restart stream.')),
    onSettled: async (_data, error, _vars, context) => {
      const targetAccount = context?.targetAccount ?? activeAccount
      const targetScope = targetAccount === null ? 'none' : String(targetAccount)
      if (error) {
        setSavedWhileRunning((prev) => (prev && prev.scope === targetScope ? null : prev))
      }
      await Promise.all([invalidateStatus(targetAccount), invalidateLiveSummary()])
      if (error) {
        const fresh = queryClient.getQueryData<StreamStatusData>(streamKeys.status(targetAccount))
        if (fresh) {
          const freshForm = configToFormState(fresh.config)
          setDraft((prev) =>
            prev && prev.scope === targetScope && areFormsEqual(prev.values, freshForm)
              ? null
              : prev,
          )
          setVideoModeOverride((prev) =>
            prev &&
            prev.scope === targetScope &&
            inferVideoSourceMode(freshForm.customInput) === prev.mode
              ? null
              : prev,
          )
        }
      }
    },
  })

  const clearLogsMutation = useMutation({
    mutationFn: clearStreamLogs,
    onMutate: () => ({ targetAccount: activeAccount }),
    onSuccess: async (_data, _vars, context) => {
      const targetAccount = context?.targetAccount ?? activeAccount
      await invalidateStatus(targetAccount)
      toast.success('Stream logs cleared')
    },
    onError: (error) => toast.danger(getErrorMessage(error, 'Could not clear stream logs.')),
  })

  const resetStatsMutation = useMutation({
    mutationFn: resetStreamStats,
    onMutate: () => ({ targetAccount: activeAccount }),
    onSuccess: async (updated, _vars, context) => {
      const targetAccount = context?.targetAccount ?? activeAccount
      queryClient.setQueryData(streamKeys.status(targetAccount), updated)
      await invalidateStatus(targetAccount)
      toast.success('Stream stats reset')
    },
    onError: (error) => toast.danger(getErrorMessage(error, 'Could not reset stream stats.')),
  })

  const tickNow = useTickingNow(isStreaming)
  const tickDelta =
    isStreaming && statusQuery.dataUpdatedAt > 0
      ? Math.max(0, tickNow - statusQuery.dataUpdatedAt)
      : 0
  const liveSessionMs = isStreaming
    ? (statusData?.sessionElapsedMs ?? 0) + tickDelta
    : (statusData?.sessionElapsedMs ?? 0)
  const liveTotalMs = isStreaming
    ? (statusData?.totalStreamMs ?? 0) + tickDelta
    : (statusData?.totalStreamMs ?? 0)

  const deleteVideoMutation = useMutation({
    mutationFn: deleteStreamVideo,
    onSuccess: (videos, deletedFilename) => {
      queryClient.setQueryData(streamKeys.videos, (prev: { maxUploadMb: number } | undefined) => ({
        maxUploadMb: prev?.maxUploadMb ?? 100,
        videos,
      }))
      if (form.customInput.trim() === `data/stream-videos/${deletedFilename}`) {
        updateForm('customInput', DEFAULT_LOCAL_VIDEO)
      }
      toast.success('Video removed')
    },
    onError: (error) => toast.danger(getErrorMessage(error, 'Could not delete video.')),
  })

  const handleVideoFile = async (file: File | undefined) => {
    if (!file || uploadPercent !== null) return
    setUploadPercent(0)
    try {
      const { video, videos } = await uploadStreamVideo(file, (pct) => setUploadPercent(pct))
      queryClient.setQueryData(streamKeys.videos, (prev: { maxUploadMb: number } | undefined) => ({
        maxUploadMb: prev?.maxUploadMb ?? 100,
        videos,
      }))
      updateForm('customInput', video.path)
      setVideoModeOverride({ scope: accountScope, mode: 'local' })
      toast.success(`Uploaded ${video.name}`)
    } catch (error) {
      toast.danger(getErrorMessage(error, 'Could not upload video.'))
    } finally {
      setUploadPercent(null)
      if (fileInputRef.current) fileInputRef.current.value = ''
    }
  }

  const handleVideoDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault()
    setDragActive(false)
    const file = e.dataTransfer.files?.[0]
    if (file) void handleVideoFile(file)
  }

  const formatFileSize = (bytes: number): string => {
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    if (bytes >= 1024) return `${Math.round(bytes / 1024)} KB`
    return `${bytes} B`
  }

  const busy =
    saveConfigMutation.isPending ||
    startMutation.isPending ||
    stopMutation.isPending ||
    saveAndRestartMutation.isPending ||
    clearLogsMutation.isPending ||
    resetStatsMutation.isPending

  const trimmedGuildId = form.guildId.trim()
  const trimmedChannelId = form.channelId.trim()
  const canStart = trimmedGuildId !== '' && trimmedChannelId !== ''

  const guilds = guildsQuery.data ?? []
  const channels = channelsQuery.data ?? []
  const selectedGuildValue = guilds.some((g) => g.id === trimmedGuildId) ? trimmedGuildId : ''
  const selectedChannelValue = channels.some((c) => c.id === trimmedChannelId)
    ? trimmedChannelId
    : ''

  const hasCustomGuildId =
    trimmedGuildId !== '' && !guildsQuery.isPending && !guilds.some((g) => g.id === trimmedGuildId)
  const hasCustomChannelId =
    trimmedChannelId !== '' &&
    trimmedGuildId !== '' &&
    !channelsQuery.isPending &&
    !channels.some((c) => c.id === trimmedChannelId)
  const showManualIds = manualIdsOpen || hasCustomGuildId || hasCustomChannelId

  const hasSavedWhileRunning =
    isRunning &&
    savedWhileRunning !== null &&
    savedWhileRunning.scope === accountScope &&
    savedWhileRunning.value
  const liveTargetDiffers =
    isRunning &&
    ((statusData?.guildId !== '' &&
      trimmedGuildId !== '' &&
      statusData?.guildId !== trimmedGuildId) ||
      (statusData?.channelId !== '' &&
        trimmedChannelId !== '' &&
        statusData?.channelId !== trimmedChannelId))
  const restartNeeded = isRunning && (isDirty || hasSavedWhileRunning || liveTargetDiffers)

  const colorPickerValue = colorToPickerHex(form.color)
  const activePreset = statusData?.presets.find(
    (preset) => preset.id === (statusData.config.preset || form.preset),
  )
  const telemetryLabel = formatActiveTelemetry(
    activePreset,
    statusData?.config.streamType ?? form.streamType,
  )
  const milestone = getBadgeMilestoneProgress(liveTotalMs)

  const updateForm = <K extends keyof StreamFormState>(key: K, value: StreamFormState[K]) => {
    setDraft((prev) => {
      const base = prev && prev.scope === accountScope ? prev.values : serverForm
      return { scope: accountScope, values: { ...base, [key]: value } }
    })
  }

  const handleSelectGuild = (guildId: string) => {
    setDraft((prev) => {
      const base = prev && prev.scope === accountScope ? prev.values : serverForm
      return {
        scope: accountScope,
        values: {
          ...base,
          guildId,
          channelId: base.guildId.trim() === guildId.trim() ? base.channelId : '',
        },
      }
    })
  }

  const handleSelectVideoSource = (mode: VideoSourceMode) => {
    setVideoModeOverride({ scope: accountScope, mode })
    if (mode === 'solid') {
      updateForm('customInput', '')
    } else if (mode === 'local' && STREAM_URL_RE.test(form.customInput.trim())) {
      updateForm('customInput', '')
    } else if (
      mode === 'url' &&
      form.customInput.trim() !== '' &&
      !STREAM_URL_RE.test(form.customInput.trim())
    ) {
      updateForm('customInput', '')
    }
  }

  const handleDiscard = () => {
    setDraft((prev) => (prev && prev.scope === accountScope ? null : prev))
    setVideoModeOverride((prev) => (prev && prev.scope === accountScope ? null : prev))
  }

  const handleSaveConfig = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    saveConfigMutation.mutate(formStateToPatch(form))
  }

  const handleStart = () => {
    if (!canStart) {
      toast.danger('Please select or enter both a Server (Guild ID) and a Voice Channel ID.')
      return
    }
    startMutation.mutate(formStateToPatch(form))
  }

  const handleSaveAndRestart = () => {
    if (!canStart) {
      toast.danger('Please select or enter both a Server (Guild ID) and a Voice Channel ID.')
      return
    }
    saveAndRestartMutation.mutate(formStateToPatch(form))
  }

  const targetGuildText = statusData?.guildName || statusData?.guildId || 'Not configured'
  const targetChannelText = statusData?.channelName
    ? `#${statusData.channelName}`
    : statusData?.channelId
      ? `#${statusData.channelId}`
      : 'Select a voice channel below'

  return (
    <div className="space-y-4">
      <PageHeader
        title="Stream Badge"
        description="Stream Go Live 24/7 in a voice channel using native FFmpeg + WebRTC (no Chrome required)."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              onClick={handleStart}
              disabled={busy || isRunning || statusQuery.isPending || !canStart}
            >
              {startMutation.isPending ? (
                <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
              ) : (
                <PlayIcon aria-hidden="true" />
              )}
              Start
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => stopMutation.mutate()}
              disabled={busy || !isRunning || statusQuery.isPending}
            >
              {stopMutation.isPending ? (
                <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
              ) : (
                <SquareIcon aria-hidden="true" />
              )}
              Stop
            </Button>
          </div>
        }
      />

      {statusQuery.isPending ? (
        <TableSkeleton rows={4} label="Loading stream badge status" />
      ) : statusQuery.isError ? (
        <ErrorState error={statusQuery.error} onRetry={() => void statusQuery.refetch()} />
      ) : (
        <>
          {!statusQuery.data.ffmpegAvailable && (
            <Alert variant="destructive" role="alert">
              <TriangleAlertIcon aria-hidden="true" />
              <AlertTitle>FFmpeg not available</AlertTitle>
              <AlertDescription>
                FFmpeg was not detected on this system. Install FFmpeg or configure{' '}
                <code className="font-mono text-xs">FFMPEG_PATH</code> /{' '}
                <code className="font-mono text-xs">ffmpeg-static</code> before starting a stream.
              </AlertDescription>
            </Alert>
          )}

          {statusQuery.data.lastError && (
            <Alert variant="destructive" role="alert">
              <TriangleAlertIcon aria-hidden="true" />
              <AlertTitle>Stream error</AlertTitle>
              <AlertDescription>{statusQuery.data.lastError}</AlertDescription>
            </Alert>
          )}

          <section
            aria-label="Stream summary"
            className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4"
          >
            <Card size="sm">
              <CardContent>
                <div className="flex items-center gap-2">
                  <RadioIcon
                    aria-hidden="true"
                    className="size-4 shrink-0 text-muted-foreground"
                  />
                  <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                    Status
                  </span>
                </div>
                <div className="mt-2 flex min-h-7 flex-wrap items-center gap-2">
                  <StatusBadge status={statusQuery.data.status} />
                  <span className="truncate font-mono text-[11px] text-muted-foreground">
                    Reconnects: {statusQuery.data.reconnectCount}
                  </span>
                </div>
                <div className="mt-1.5">
                  <span
                    className="inline-block max-w-full truncate rounded-md border bg-default/50 px-2 py-0.5 font-mono text-[11px] text-muted-foreground"
                    title={telemetryLabel}
                  >
                    {telemetryLabel}
                  </span>
                </div>
              </CardContent>
            </Card>

            <Card size="sm">
              <CardContent>
                <div className="flex items-center gap-2">
                  <TimerIcon
                    aria-hidden="true"
                    className="size-4 shrink-0 text-muted-foreground"
                  />
                  <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                    Current Session
                  </span>
                </div>
                <div className="mt-2 min-h-7 font-mono text-lg leading-7 font-medium tabular-nums">
                  {formatSessionDuration(liveSessionMs)}
                </div>
                <p className="mt-1 truncate text-xs text-muted-foreground">
                  {isStreaming
                    ? 'Active Go Live / camera session'
                    : isRunning
                      ? 'Establishing voice stream…'
                      : 'Not currently streaming'}
                </p>
              </CardContent>
            </Card>

            <Card size="sm">
              <CardContent>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <ClockIcon
                      aria-hidden="true"
                      className="size-4 shrink-0 text-muted-foreground"
                    />
                    <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                      Total Farmed Time
                    </span>
                  </div>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        disabled={busy || liveTotalMs === 0}
                        aria-label="Reset farmed stream stats"
                      >
                        <RotateCcwIcon aria-hidden="true" className="size-3" />
                        Reset
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent size="sm">
                      <AlertDialogHeader>
                        <AlertDialogMedia>
                          <TriangleAlertIcon aria-hidden="true" />
                        </AlertDialogMedia>
                        <AlertDialogTitle>Reset total farmed time?</AlertDialogTitle>
                        <AlertDialogDescription>
                          This resets the accumulated stream duration counter for the active account
                          back to 0h 0m.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                          variant="destructive"
                          onClick={() => resetStatsMutation.mutate()}
                          disabled={resetStatsMutation.isPending}
                        >
                          {resetStatsMutation.isPending && (
                            <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
                          )}
                          Reset stats
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
                <div className="mt-2 min-h-7 font-mono text-lg leading-7 font-medium tabular-nums">
                  {formatTotalDuration(liveTotalMs)}
                </div>
                <Progress
                  value={milestone.percent}
                  className="mt-2 h-1.5"
                  aria-label={`Streaming badge milestone progress: ${milestone.percent} percent`}
                />
                <p className="mt-1 truncate text-xs text-muted-foreground">{milestone.label}</p>
              </CardContent>
            </Card>

            <Card size="sm">
              <CardContent>
                <div className="flex items-center gap-2">
                  <Volume2Icon
                    aria-hidden="true"
                    className="size-4 shrink-0 text-muted-foreground"
                  />
                  <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                    Target Voice Channel
                  </span>
                </div>
                <div
                  className="mt-2 min-h-7 truncate text-sm leading-7 font-medium"
                  title={targetGuildText}
                >
                  {targetGuildText}
                </div>
                <p
                  className="mt-1 truncate text-xs text-muted-foreground"
                  title={targetChannelText}
                >
                  {targetChannelText}
                </p>
              </CardContent>
            </Card>
          </section>

          <Card>
            <CardHeader>
              <CardTitle>Configuration</CardTitle>
              <CardDescription>
                Pick a server and voice channel, choose a quality preset and video source, then
                start streaming.
              </CardDescription>
              {isDirty && (
                <CardAction>
                  <Badge variant="outline">Unsaved changes</Badge>
                </CardAction>
              )}
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveConfig} className="space-y-5">
                <div className="space-y-3">
                  <div className="grid gap-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label htmlFor="stream-server-select">Server</Label>
                      <Select
                        value={selectedGuildValue}
                        onValueChange={handleSelectGuild}
                        disabled={guildsQuery.isPending || guilds.length === 0}
                      >
                        <SelectTrigger
                          id="stream-server-select"
                          className="w-full"
                          aria-label="Server"
                        >
                          <SelectValue
                            placeholder={
                              guildsQuery.isPending
                                ? 'Loading servers…'
                                : guilds.length === 0
                                  ? 'No servers found'
                                  : trimmedGuildId !== ''
                                    ? 'Custom server ID entered'
                                    : 'Select server'
                            }
                          />
                        </SelectTrigger>
                        <SelectContent>
                          {guilds.map((guild) => (
                            <SelectItem key={guild.id} value={guild.id}>
                              {guild.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {guildsQuery.isError && (
                        <p role="alert" className="text-xs text-destructive">
                          Could not load servers:{' '}
                          {getErrorMessage(guildsQuery.error, 'Please try again.')}
                        </p>
                      )}
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="stream-channel-select">Voice Channel</Label>
                      <Select
                        value={selectedChannelValue}
                        onValueChange={(channelId) => updateForm('channelId', channelId)}
                        disabled={
                          trimmedGuildId === '' || channelsQuery.isPending || channels.length === 0
                        }
                      >
                        <SelectTrigger
                          id="stream-channel-select"
                          className="w-full"
                          aria-label="Voice channel"
                        >
                          <SelectValue
                            placeholder={
                              trimmedGuildId === ''
                                ? 'Pick a server first'
                                : channelsQuery.isPending
                                  ? 'Loading channels…'
                                  : channels.length === 0
                                    ? 'No voice channels found'
                                    : trimmedChannelId !== ''
                                      ? 'Custom channel ID entered'
                                      : 'Select voice channel'
                            }
                          />
                        </SelectTrigger>
                        <SelectContent>
                          {channels.map((channel) => (
                            <SelectItem key={channel.id} value={channel.id}>
                              {channel.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      {channelsQuery.isError && (
                        <p role="alert" className="text-xs text-destructive">
                          Could not load voice channels:{' '}
                          {getErrorMessage(channelsQuery.error, 'Please try again.')}
                        </p>
                      )}
                    </div>
                  </div>

                  <div>
                    <button
                      type="button"
                      onClick={() => setManualIdsOpen((open) => !open)}
                      aria-expanded={showManualIds}
                      className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {showManualIds ? (
                        <ChevronDownIcon aria-hidden="true" className="size-3.5" />
                      ) : (
                        <ChevronRightIcon aria-hidden="true" className="size-3.5" />
                      )}
                      Enter IDs manually
                      {(hasCustomGuildId || hasCustomChannelId) && (
                        <span className="rounded bg-default px-1.5 py-0.5 text-[11px] text-foreground">
                          Custom ID active
                        </span>
                      )}
                    </button>

                    {showManualIds && (
                      <div className="mt-2.5 grid gap-4 rounded-lg border bg-default/25 p-3 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <Label htmlFor="stream-guild-id">Guild ID (manual override)</Label>
                          <Input
                            id="stream-guild-id"
                            value={form.guildId}
                            onChange={(e) => handleSelectGuild(e.target.value)}
                            placeholder="Paste Discord server ID"
                            className="font-mono text-xs"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <Label htmlFor="stream-channel-id">
                            Voice Channel ID (manual override)
                          </Label>
                          <Input
                            id="stream-channel-id"
                            value={form.channelId}
                            onChange={(e) => updateForm('channelId', e.target.value)}
                            placeholder="Paste Discord voice channel ID"
                            className="font-mono text-xs"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="stream-preset-select">Quality Preset</Label>
                    <Select
                      value={form.preset}
                      onValueChange={(value) => updateForm('preset', value)}
                    >
                      <SelectTrigger
                        id="stream-preset-select"
                        className="w-full"
                        aria-label="Quality preset"
                      >
                        <SelectValue placeholder="Select preset" />
                      </SelectTrigger>
                      <SelectContent>
                        {statusQuery.data.presets.map((preset) => (
                          <SelectItem key={preset.id} value={preset.id}>
                            {preset.label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="stream-type-select">Stream Type</Label>
                    <Select
                      value={form.streamType}
                      onValueChange={(value) =>
                        updateForm('streamType', value === 'camera' ? 'camera' : 'go-live')
                      }
                    >
                      <SelectTrigger
                        id="stream-type-select"
                        className="w-full"
                        aria-label="Stream type"
                      >
                        <SelectValue placeholder="Select stream type" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="go-live">Go Live (Badge)</SelectItem>
                        <SelectItem value="camera">Camera</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>

                <div className="space-y-3 rounded-lg border p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Label>Video Source</Label>
                    <div
                      role="radiogroup"
                      aria-label="Video source"
                      className="inline-flex rounded-md border bg-default/40 p-0.5"
                    >
                      {(
                        [
                          { id: 'solid', label: 'Solid Color', icon: PaletteIcon },
                          { id: 'local', label: 'Default / Local Video', icon: FilmIcon },
                          { id: 'url', label: 'Stream URL', icon: GlobeIcon },
                        ] as const
                      ).map(({ id, label, icon: Icon }) => {
                        const active = sourceMode === id
                        return (
                          <button
                            key={id}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => handleSelectVideoSource(id)}
                            className={cn(
                              'inline-flex items-center gap-1.5 rounded px-2.5 py-1 text-xs font-medium transition-colors',
                              active
                                ? 'bg-primary text-primary-foreground'
                                : 'text-muted-foreground hover:text-foreground',
                            )}
                          >
                            <Icon aria-hidden="true" className="size-3.5" />
                            {label}
                          </button>
                        )
                      })}
                    </div>
                  </div>

                  {sourceMode === 'solid' && (
                    <div className="space-y-2.5 pt-1">
                      <div className="space-y-1.5">
                        <Label htmlFor="stream-color">Background Color</Label>
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            type="color"
                            value={colorPickerValue}
                            onChange={(e) => updateForm('color', pickerHexTo0x(e.target.value))}
                            aria-label="Pick background color"
                            className="size-9 shrink-0 cursor-pointer rounded-md border bg-transparent p-0.5"
                          />
                          <Input
                            id="stream-color"
                            value={form.color}
                            onChange={(e) => updateForm('color', e.target.value)}
                            placeholder="0x11111b"
                            className="w-36 font-mono text-xs"
                          />
                          <div
                            className="flex flex-wrap items-center gap-1.5"
                            role="group"
                            aria-label="Dark theme color presets"
                          >
                            {COLOR_PRESETS.map((preset) => {
                              const isSelected =
                                colorPickerValue.toLowerCase() === preset.hex.toLowerCase()
                              return (
                                <button
                                  key={preset.value}
                                  type="button"
                                  onClick={() => updateForm('color', preset.value)}
                                  title={`${preset.label} (${preset.value})`}
                                  aria-label={`Use ${preset.label} color ${preset.value}`}
                                  aria-pressed={isSelected}
                                  className={cn(
                                    'size-7 rounded-md border transition-transform hover:scale-105',
                                    isSelected && 'ring-2 ring-primary ring-offset-2 ring-offset-background',
                                  )}
                                  style={{ backgroundColor: preset.hex }}
                                />
                              )
                            })}
                          </div>
                        </div>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Lowest CPU usage — renders a static solid color frame at your selected
                        preset.
                      </p>
                    </div>
                  )}

                  {sourceMode === 'local' && (
                    <div className="space-y-3 pt-1">
                      <div
                        onDragOver={(e) => {
                          e.preventDefault()
                          setDragActive(true)
                        }}
                        onDragLeave={() => setDragActive(false)}
                        onDrop={handleVideoDrop}
                        className={cn(
                          'flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed p-4 text-center transition-colors',
                          dragActive
                            ? 'border-primary bg-primary/10'
                            : 'border-border bg-default/25 hover:border-foreground/30',
                        )}
                      >
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept=".mp4,.webm,.mkv,.mov,.gif,.png,.jpg,.jpeg,.webp,video/*,image/*"
                          className="hidden"
                          onChange={(e) => void handleVideoFile(e.target.files?.[0])}
                        />
                        <UploadIcon aria-hidden="true" className="size-5 text-muted-foreground" />
                        <div className="space-y-0.5">
                          <p className="text-xs font-medium text-foreground">
                            Drop a video or image here, or browse to upload
                          </p>
                          <p className="text-[11px] text-muted-foreground">
                            MP4, WebM, MKV, MOV, GIF, PNG, JPG, WEBP · up to{' '}
                            {videosQuery.data?.maxUploadMb ?? 100} MB · loops 24/7 locally
                          </p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={uploadPercent !== null}
                          onClick={() => fileInputRef.current?.click()}
                        >
                          {uploadPercent !== null ? (
                            <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
                          ) : (
                            <UploadIcon aria-hidden="true" />
                          )}
                          {uploadPercent !== null ? `Uploading ${uploadPercent}%…` : 'Upload Video'}
                        </Button>
                        {uploadPercent !== null && (
                          <div className="w-full max-w-xs pt-1">
                            <Progress value={uploadPercent} aria-label="Video upload progress" />
                          </div>
                        )}
                      </div>

                      {(videosQuery.data?.videos.length ?? 0) > 0 && (
                        <div className="space-y-1.5">
                          <span className="text-xs font-medium text-muted-foreground">
                            Saved videos ({videosQuery.data?.videos.length})
                          </span>
                          <div className="grid gap-1.5 sm:grid-cols-2">
                            {(videosQuery.data?.videos ?? []).map((video) => {
                              const selected = form.customInput.trim() === video.path
                              return (
                                <div
                                  key={video.path}
                                  className={cn(
                                    'flex items-center gap-2 rounded-md border px-2.5 py-2 text-xs transition-colors',
                                    selected
                                      ? 'border-primary/50 bg-primary/10'
                                      : 'border-border bg-default/30 hover:border-foreground/25',
                                  )}
                                >
                                  <button
                                    type="button"
                                    onClick={() => updateForm('customInput', video.path)}
                                    className="flex min-w-0 flex-1 items-center gap-2 text-left"
                                  >
                                    {selected ? (
                                      <CheckIcon
                                        aria-hidden="true"
                                        className="size-3.5 shrink-0 text-primary"
                                      />
                                    ) : (
                                      <FilmIcon
                                        aria-hidden="true"
                                        className="size-3.5 shrink-0 text-muted-foreground"
                                      />
                                    )}
                                    <span className="min-w-0 flex-1">
                                      <span className="block truncate font-medium text-foreground">
                                        {video.name}
                                      </span>
                                      <span className="block font-mono text-[11px] text-muted-foreground">
                                        {formatFileSize(video.size)}
                                        {video.isDefault ? ' · Built-in' : ''}
                                      </span>
                                    </span>
                                  </button>
                                  {!video.isDefault && (
                                    <AlertDialog>
                                      <AlertDialogTrigger asChild>
                                        <Button
                                          type="button"
                                          size="icon-sm"
                                          variant="ghost"
                                          disabled={deleteVideoMutation.isPending}
                                          aria-label={`Delete ${video.name}`}
                                          className="shrink-0 text-muted-foreground hover:text-destructive"
                                        >
                                          <Trash2Icon aria-hidden="true" className="size-3.5" />
                                        </Button>
                                      </AlertDialogTrigger>
                                      <AlertDialogContent size="sm">
                                        <AlertDialogHeader>
                                          <AlertDialogMedia>
                                            <Trash2Icon aria-hidden="true" />
                                          </AlertDialogMedia>
                                          <AlertDialogTitle>Delete uploaded video?</AlertDialogTitle>
                                          <AlertDialogDescription>
                                            This permanently removes {video.name} from the server.
                                          </AlertDialogDescription>
                                        </AlertDialogHeader>
                                        <AlertDialogFooter>
                                          <AlertDialogCancel>Cancel</AlertDialogCancel>
                                          <AlertDialogAction
                                            variant="destructive"
                                            onClick={() => deleteVideoMutation.mutate(video.filename)}
                                          >
                                            Delete
                                          </AlertDialogAction>
                                        </AlertDialogFooter>
                                      </AlertDialogContent>
                                    </AlertDialog>
                                  )}
                                </div>
                              )
                            })}
                          </div>
                        </div>
                      )}

                      <div className="space-y-1.5">
                        <Label htmlFor="stream-custom-input">Local Video Path</Label>
                        <Input
                          id="stream-custom-input"
                          value={form.customInput}
                          onChange={(e) => updateForm('customInput', e.target.value)}
                          placeholder={DEFAULT_LOCAL_VIDEO}
                          className="font-mono text-xs"
                        />
                        <p className="text-xs text-muted-foreground">
                          Background color is ignored while streaming a local video or image file.
                        </p>
                      </div>
                    </div>
                  )}

                  {sourceMode === 'url' && (
                    <div className="space-y-2 pt-1">
                      <Label htmlFor="stream-custom-input">Stream URL</Label>
                      <Input
                        id="stream-custom-input"
                        value={form.customInput}
                        onChange={(e) => updateForm('customInput', e.target.value)}
                        placeholder="https://youtube.com/watch?v=... or https://example.com/stream.m3u8"
                        className="font-mono text-xs"
                      />
                      <p className="text-xs text-muted-foreground">
                        Supports YouTube / YouTube Live, TikTok, Twitch (auto-resolved via yt-dlp),
                        as well as direct .mp4, .m3u8 (HLS), and RTMP/RTSP URLs. Background color is
                        ignored.
                      </p>
                    </div>
                  )}
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
                    <div className="space-y-0.5">
                      <Label htmlFor="stream-auto-reconnect">Auto-Reconnect</Label>
                      <p className="text-xs text-muted-foreground">
                        Automatically rejoin and restart if voice disconnects or FFmpeg exits.
                      </p>
                    </div>
                    <Switch
                      id="stream-auto-reconnect"
                      checked={form.autoReconnect}
                      onCheckedChange={(checked) => updateForm('autoReconnect', checked)}
                      aria-label="Auto-Reconnect"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-3 rounded-lg border p-3">
                    <div className="space-y-0.5">
                      <Label htmlFor="stream-auto-start">Auto-Start on Boot</Label>
                      <p className="text-xs text-muted-foreground">
                        Start streaming automatically whenever this account connects on startup.
                      </p>
                    </div>
                    <Switch
                      id="stream-auto-start"
                      checked={form.autoStart}
                      onCheckedChange={(checked) => updateForm('autoStart', checked)}
                      aria-label="Auto-Start on Boot"
                    />
                  </div>
                </div>

                {restartNeeded && (
                  <div
                    role="status"
                    className="flex items-start gap-2.5 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2.5 text-xs text-amber-700 dark:text-amber-300"
                  >
                    <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
                    <span>Changes require restarting the active stream to take effect.</span>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3 border-t border-separator pt-4">
                  <p className="text-xs text-muted-foreground">
                    {statusQuery.data.ffmpegAvailable && statusQuery.data.ffmpegPath ? (
                      <>
                        FFmpeg ready:{' '}
                        <code className="font-mono text-[11px]">{statusQuery.data.ffmpegPath}</code>
                      </>
                    ) : (
                      'Start Streaming applies the current form settings immediately.'
                    )}
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    {isDirty && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={handleDiscard}
                        disabled={busy}
                      >
                        <Undo2Icon aria-hidden="true" />
                        Discard
                      </Button>
                    )}
                    <Button
                      type="submit"
                      variant="outline"
                      size="sm"
                      disabled={busy || !isDirty}
                    >
                      {saveConfigMutation.isPending ? (
                        <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
                      ) : (
                        <SaveIcon aria-hidden="true" />
                      )}
                      Save Config
                    </Button>
                    {restartNeeded ? (
                      <Button
                        type="button"
                        size="sm"
                        onClick={handleSaveAndRestart}
                        disabled={busy || !canStart}
                      >
                        {saveAndRestartMutation.isPending ? (
                          <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
                        ) : (
                          <RefreshCwIcon aria-hidden="true" />
                        )}
                        Save &amp; Restart
                      </Button>
                    ) : (
                      <Button
                        type="button"
                        size="sm"
                        onClick={handleStart}
                        disabled={busy || isRunning || !canStart}
                      >
                        {startMutation.isPending ? (
                          <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
                        ) : (
                          <PlayIcon aria-hidden="true" />
                        )}
                        Start Streaming
                      </Button>
                    )}
                  </div>
                </div>
              </form>
            </CardContent>
          </Card>

          <LiveLogPanel
            title="Stream logs"
            description="Live FFmpeg & WebRTC activity for the active account."
            logs={statusQuery.data.logs}
            emptyMessage="No log output yet. Start a stream to see live FFmpeg and voice events here."
            onClear={() => clearLogsMutation.mutate()}
            clearPending={clearLogsMutation.isPending}
            downloadFilename="stream-logs.log"
          />
        </>
      )}
    </div>
  )
}
