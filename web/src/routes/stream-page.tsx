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
  FolderOpenIcon,
  LoaderCircleIcon,
  PaletteIcon,
  PlayIcon,
  RefreshCwIcon,
  RotateCcwIcon,
  SaveIcon,
  SlidersHorizontalIcon,
  SquareIcon,
  TimerIcon,
  Trash2Icon,
  TriangleAlertIcon,
  Undo2Icon,
  UploadIcon,
  Volume2Icon,
} from 'lucide-react'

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
import type { StreamConfigPatch, StreamStatusData } from '@/api/stream'
import { ErrorState, TableSkeleton } from '@/components/commands/list-states'
import { PageHeader } from '@/components/commands/page-header'
import {
  COLOR_PRESETS,
  DEFAULT_FORM_STATE,
  DEFAULT_LOCAL_VIDEO,
  areFormsEqual,
  colorToPickerHex,
  configToFormState,
  formStateToPatch,
  formatActiveTelemetry,
  inferVideoSourceMode,
  pickerHexTo0x,
  type StreamFormState,
  type VideoSourceMode,
} from '@/components/stream/stream-helpers'
import {
  SessionDurationText,
  StatusBadge,
  TotalStreamedText,
} from '@/components/stream/stream-status-widgets'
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
import { StatusPill } from '@/components/ui/status-badge'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { UnsavedChangesDialog } from '@/components/ui/unsaved-changes-dialog'
import { useDocumentHidden } from '@/hooks/use-document-hidden'
import { useSaveShortcut } from '@/hooks/use-save-shortcut'
import { useUnsavedChanges } from '@/hooks/use-unsaved-changes'
import { friendlyErrorMessage } from '@/lib/errors'
import { formatFileSize } from '@/lib/format'
import { cn } from '@/lib/utils'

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
  const [activeTab, setActiveTab] = useState('config')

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
  const unsavedPrompt = useUnsavedChanges(isDirty)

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
      toast.danger(friendlyErrorMessage(error, 'Could not save stream configuration.')),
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
    onError: (error) => toast.danger(friendlyErrorMessage(error, 'Could not start stream.')),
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
    onError: (error) => toast.danger(friendlyErrorMessage(error, 'Could not stop stream.')),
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
      toast.danger(friendlyErrorMessage(error, 'Could not save and restart stream.')),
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
    onError: (error) => toast.danger(friendlyErrorMessage(error, 'Could not clear stream logs.')),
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
    onError: (error) => toast.danger(friendlyErrorMessage(error, 'Could not reset stream stats.')),
  })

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
    onError: (error) => toast.danger(friendlyErrorMessage(error, 'Could not delete video.')),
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
      toast.danger(friendlyErrorMessage(error, 'Could not upload video.'))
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
    } else if (mode === 'local' && form.customInput.trim() === '') {
      const defaultVideo =
        videosQuery.data?.videos.find((v) => v.isDefault)?.path ??
        videosQuery.data?.videos[0]?.path ??
        DEFAULT_LOCAL_VIDEO
      updateForm('customInput', defaultVideo)
    }
  }

  const handleDiscard = () => {
    setDraft((prev) => (prev && prev.scope === accountScope ? null : prev))
    setVideoModeOverride((prev) => (prev && prev.scope === accountScope ? null : prev))
  }

  const handleSave = () => {
    saveConfigMutation.mutate(formStateToPatch(form))
  }

  useSaveShortcut(isDirty && !busy, handleSave)

  const handleSaveConfig = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    handleSave()
  }

  const handleStart = () => {
    if (!canStart) {
      toast.danger('Please select or enter both a Server ID and a Voice Channel ID.')
      return
    }
    startMutation.mutate(formStateToPatch(form))
  }

  const handleSaveAndRestart = () => {
    if (!canStart) {
      toast.danger('Please select or enter both a Server ID and a Voice Channel ID.')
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
  const uploadedVideos = videosQuery.data?.videos ?? []

  return (
    <div className="space-y-5">
      <PageHeader
        title="Stream Badge"
        description="Stream Go Live 24/7 in a voice channel using native FFmpeg + WebRTC (no Chrome required)."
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
              <AlertDescription className="space-y-2">
                <p>FFmpeg is not installed on the server, so video streaming is unavailable.</p>
                <details className="rounded-[3px] border border-destructive/25 bg-card/80 px-3 py-2 text-xs text-foreground">
                  <summary className="cursor-pointer rounded-[3px] font-medium select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
                    Server setup details
                  </summary>
                  <p className="mt-1.5 text-muted-foreground">
                    Install FFmpeg on the host system, configure{' '}
                    <code className="font-mono text-xs text-foreground">FFMPEG_PATH</code>, or install{' '}
                    <code className="font-mono text-xs text-foreground">ffmpeg-static</code> before starting a stream.
                  </p>
                </details>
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

          {/* Always-visible Top Control Strip */}
          <section aria-label="Stream control and telemetry">
            <Card className="gap-0 overflow-hidden p-0">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-separator bg-secondary/50 px-4 py-3">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusBadge status={statusQuery.data.status} />
                  <span
                    className="inline-block max-w-full truncate rounded-[3px] border border-border bg-card px-2 py-0.5 font-mono text-xs font-medium text-foreground"
                    title={telemetryLabel}
                  >
                    {telemetryLabel}
                  </span>
                  <Badge variant="outline">
                    Reconnects: <span className="ml-1 font-mono tabular-nums">{statusQuery.data.reconnectCount}</span>
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center gap-2">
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
                    Start Stream
                  </Button>

                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button
                        type="button"
                        size="sm"
                        variant={isRunning ? 'destructive' : 'outline'}
                        disabled={busy || !isRunning}
                      >
                        {stopMutation.isPending ? (
                          <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
                        ) : (
                          <SquareIcon aria-hidden="true" />
                        )}
                        Stop Stream
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent size="sm">
                      <AlertDialogHeader>
                        <AlertDialogMedia>
                          <TriangleAlertIcon aria-hidden="true" />
                        </AlertDialogMedia>
                        <AlertDialogTitle>Stop active stream?</AlertDialogTitle>
                        <AlertDialogDescription>
                          Ending the stream will disconnect from voice and reset the current live session duration.
                        </AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                          variant="destructive"
                          onClick={() => stopMutation.mutate()}
                          disabled={stopMutation.isPending}
                        >
                          {stopMutation.isPending && (
                            <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
                          )}
                          Stop stream
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>

                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={busy || (statusQuery.data.totalStreamMs === 0 && !isStreaming)}
                        aria-label="Reset farmed stream stats"
                      >
                        <RotateCcwIcon aria-hidden="true" />
                        Reset Stats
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
              </div>

              {!canStart && !isRunning && (
                <p className="border-b border-separator bg-secondary/30 px-4 py-2 text-xs text-muted-foreground">
                  Select a server and voice channel in Configuration to start streaming.
                </p>
              )}

              <div className="grid grid-cols-1 divide-y divide-separator sm:grid-cols-2 sm:divide-x sm:divide-y-0">
                <div className="flex min-w-0 items-start gap-3 px-4 py-3.5">
                  <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-[3px] border border-border bg-secondary text-foreground">
                    <Volume2Icon aria-hidden="true" className="size-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-muted-foreground">
                      Target voice channel
                    </p>
                    <p
                      className="mt-0.5 truncate font-heading text-sm font-semibold text-foreground"
                      title={targetGuildText}
                    >
                      {targetGuildText}
                    </p>
                    <p
                      className="truncate font-mono text-xs text-muted-foreground"
                      title={targetChannelText}
                    >
                      {targetChannelText}
                    </p>
                  </div>
                </div>

                <div className="flex min-w-0 items-start gap-3 px-4 py-3.5">
                  <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-[3px] border border-border bg-secondary text-foreground">
                    <TimerIcon aria-hidden="true" className="size-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-muted-foreground">
                      Session duration
                    </p>
                    <div className="mt-0.5 font-mono text-xl leading-tight font-semibold tracking-tight text-foreground tabular-nums">
                      <SessionDurationText
                        isStreaming={isStreaming}
                        sessionElapsedMs={statusQuery.data.sessionElapsedMs}
                        dataUpdatedAt={statusQuery.dataUpdatedAt}
                      />
                    </div>
                    <p className="truncate text-xs text-muted-foreground">
                      {isStreaming
                        ? 'Active Go Live / camera session'
                        : isRunning
                          ? 'Establishing voice stream…'
                          : 'Not currently streaming'}
                    </p>
                  </div>
                </div>
              </div>
            </Card>
          </section>

          {/* Main Structured Workspace */}
          <div className="grid items-start gap-6 xl:grid-cols-12">
            <form onSubmit={handleSaveConfig} className="min-w-0 space-y-5 xl:col-span-7">
              <Tabs value={activeTab} onValueChange={setActiveTab} className="gap-4">
                <TabsList className="w-full sm:w-fit">
                  <TabsTrigger value="config" className="whitespace-nowrap px-2.5 sm:px-4">
                    <SlidersHorizontalIcon aria-hidden="true" className="size-3.5" />
                    Configuration
                  </TabsTrigger>
                  <TabsTrigger value="library" className="whitespace-nowrap px-2.5 sm:px-4">
                    <FilmIcon aria-hidden="true" className="size-3.5" />
                    Video Library
                    {uploadedVideos.length > 0 && (
                      <span className="ml-0.5 rounded-[3px] border border-separator bg-card px-1.5 py-0.5 font-mono text-xs font-medium text-foreground tabular-nums">
                        {uploadedVideos.length}
                      </span>
                    )}
                  </TabsTrigger>
                </TabsList>

                <TabsContent value="config" className="space-y-5">
                  <Card className="gap-0 overflow-hidden p-0">
                    <CardHeader className="border-b border-separator bg-secondary/50 px-4 py-3">
                      <div className="space-y-0.5">
                        <CardTitle>Target &amp; stream settings</CardTitle>
                        <CardDescription>
                          Pick a server and voice channel, set quality preset, and configure auto-reconnect.
                        </CardDescription>
                      </div>
                      {isDirty && (
                        <CardAction>
                          <StatusPill tone="idle" label="Unsaved" />
                        </CardAction>
                      )}
                    </CardHeader>
                    <CardContent className="space-y-4 p-4">
                      <div className="space-y-3">
                        <div className="grid gap-4 sm:grid-cols-2">
                          <div className="space-y-1.5">
                            <Label htmlFor="stream-server-select" className="text-[13px] font-semibold">
                              Server
                            </Label>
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
                                {friendlyErrorMessage(guildsQuery.error, 'Please try again.')}
                              </p>
                            )}
                          </div>

                          <div className="space-y-1.5">
                            <Label htmlFor="stream-channel-select" className="text-[13px] font-semibold">
                              Voice Channel
                            </Label>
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
                                {friendlyErrorMessage(channelsQuery.error, 'Please try again.')}
                              </p>
                            )}
                          </div>
                        </div>

                        <div>
                          <button
                            type="button"
                            onClick={() => setManualIdsOpen((open) => !open)}
                            aria-expanded={showManualIds}
                            className="inline-flex items-center gap-1.5 rounded-[3px] text-xs font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                          >
                            {showManualIds ? (
                              <ChevronDownIcon aria-hidden="true" className="size-3.5" />
                            ) : (
                              <ChevronRightIcon aria-hidden="true" className="size-3.5" />
                            )}
                            Enter IDs manually
                            {(hasCustomGuildId || hasCustomChannelId) && (
                              <Badge variant="default" className="ml-1">
                                Custom ID active
                              </Badge>
                            )}
                          </button>

                          {showManualIds && (
                            <div className="mt-2.5 grid gap-4 rounded-[3px] border border-separator bg-secondary/40 p-3.5 sm:grid-cols-2">
                              <div className="space-y-1.5">
                                <Label htmlFor="stream-guild-id" className="text-[13px] font-semibold">
                                  Server ID (manual override)
                                </Label>
                                <Input
                                  id="stream-guild-id"
                                  value={form.guildId}
                                  onChange={(e) => handleSelectGuild(e.target.value)}
                                  placeholder="Paste Discord server ID"
                                  className="font-mono text-xs"
                                />
                              </div>

                              <div className="space-y-1.5">
                                <Label htmlFor="stream-channel-id" className="text-[13px] font-semibold">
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

                      <div className="grid gap-4 border-t border-separator pt-4 sm:grid-cols-2">
                        <div className="space-y-1.5">
                          <Label htmlFor="stream-preset-select" className="text-[13px] font-semibold">
                            Quality Preset
                          </Label>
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
                          <Label htmlFor="stream-type-select" className="text-[13px] font-semibold">
                            Stream Type
                          </Label>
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
                          <p className="text-xs text-muted-foreground">
                            Go Live (Badge) streams your screen and counts toward milestones; Camera broadcasts as a webcam feed.
                          </p>
                        </div>
                      </div>

                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="flex items-center justify-between gap-3 rounded-[3px] border border-separator bg-secondary/40 p-3.5 shadow-none">
                          <div className="space-y-0.5">
                            <Label htmlFor="stream-auto-reconnect" className="text-[13px] font-semibold">
                              Auto-Reconnect
                            </Label>
                            <p className="text-xs text-muted-foreground">
                              Rejoin if voice disconnects or FFmpeg exits.
                            </p>
                          </div>
                          <Switch
                            id="stream-auto-reconnect"
                            checked={form.autoReconnect}
                            onCheckedChange={(checked) => updateForm('autoReconnect', checked)}
                            aria-label="Auto-Reconnect"
                          />
                        </div>

                        <div className="flex items-center justify-between gap-3 rounded-[3px] border border-separator bg-secondary/40 p-3.5 shadow-none">
                          <div className="space-y-0.5">
                            <Label htmlFor="stream-auto-start" className="text-[13px] font-semibold">
                              Auto-Start on Boot
                            </Label>
                            <p className="text-xs text-muted-foreground">
                              Start streaming automatically on startup.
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
                          className="flex items-center gap-2 rounded-[3px] border border-warning/40 bg-warning/10 px-3 py-2.5 text-xs font-medium text-foreground"
                        >
                          <TriangleAlertIcon aria-hidden="true" className="size-4 shrink-0 text-warning-text" />
                          <span>
                            Saved changes to target channel, quality, or source require restarting the active stream.
                          </span>
                        </div>
                      )}

                      <div className="border-t border-separator pt-3 text-xs text-muted-foreground">
                        {statusQuery.data.ffmpegAvailable && statusQuery.data.ffmpegPath ? (
                          <p className="truncate">
                            FFmpeg ready:{' '}
                            <code className="font-mono text-xs font-medium text-foreground">
                              {statusQuery.data.ffmpegPath}
                            </code>
                          </p>
                        ) : (
                          <p>Start Stream applies the current form settings immediately.</p>
                        )}
                      </div>
                    </CardContent>
                  </Card>

                  <Card className="gap-0 overflow-hidden p-0">
                    <CardHeader className="border-b border-separator bg-secondary/50 px-4 py-3">
                      <div className="space-y-0.5">
                        <CardTitle>Video source &amp; appearance</CardTitle>
                        <CardDescription>
                          Stream a low-CPU solid canvas or loop a local video from your library.
                        </CardDescription>
                      </div>
                      <CardAction>
                        <div className="flex flex-wrap justify-start sm:justify-end">
                          <div
                            role="radiogroup"
                            aria-label="Video source"
                            className="inline-flex rounded-[3px] border border-border bg-secondary p-0.5"
                          >
                            {(
                              [
                                { id: 'solid', label: 'Solid Color', icon: PaletteIcon },
                                { id: 'local', label: 'Local Video', icon: FilmIcon },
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
                                    'inline-flex items-center gap-1.5 rounded-[3px] px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                                    active
                                      ? 'bg-primary text-primary-foreground'
                                      : 'text-muted-foreground hover:bg-card hover:text-foreground',
                                  )}
                                >
                                  <Icon aria-hidden="true" className="size-3.5" />
                                  {label}
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      </CardAction>
                    </CardHeader>

                    <CardContent className="space-y-4 p-4">
                      {sourceMode === 'solid' ? (
                        <div className="space-y-4">
                          <div className="space-y-2">
                            <Label htmlFor="stream-color" className="text-[13px] font-semibold">
                              Background Color
                            </Label>
                            <div className="flex flex-wrap items-center gap-2.5">
                              <input
                                type="color"
                                value={colorPickerValue}
                                onChange={(e) => updateForm('color', pickerHexTo0x(e.target.value))}
                                aria-label="Pick background color"
                                className="size-10 shrink-0 cursor-pointer rounded-[3px] border border-border bg-card p-0.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                              />
                              <Input
                                id="stream-color"
                                value={form.color}
                                onChange={(e) => updateForm('color', e.target.value)}
                                placeholder="0x11111b"
                                className="w-36 font-mono text-xs"
                              />
                            </div>
                          </div>

                          <div className="space-y-2">
                            <p className="text-xs font-medium text-muted-foreground">
                              Color presets
                            </p>
                            <div
                              className="flex flex-wrap items-center gap-2.5"
                              role="group"
                              aria-label="Stream canvas color presets"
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
                                      'relative flex size-9 items-center justify-center rounded-[3px] border border-border transition-transform duration-100 hover:scale-105 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                                      isSelected &&
                                        'ring-2 ring-ring ring-offset-2 ring-offset-card',
                                    )}
                                    style={{ backgroundColor: preset.hex }}
                                  >
                                    {isSelected && (
                                      <span
                                        aria-hidden="true"
                                        className="flex size-5 items-center justify-center rounded-[3px] bg-primary text-primary-foreground"
                                      >
                                        <CheckIcon className="size-3.5 stroke-[3]" />
                                      </span>
                                    )}
                                  </button>
                                )
                              })}
                            </div>
                          </div>

                          <p className="rounded-[3px] border border-separator bg-secondary/40 px-3 py-2 text-xs text-muted-foreground">
                            Lowest CPU usage — renders a static solid color frame at your selected preset.
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          <div className="space-y-1.5">
                            <Label htmlFor="stream-custom-input-summary" className="text-[13px] font-semibold">
                              Selected Video Path
                            </Label>
                            <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                              <Input
                                id="stream-custom-input-summary"
                                value={form.customInput}
                                readOnly
                                placeholder={DEFAULT_LOCAL_VIDEO}
                                className="min-w-0 flex-1 font-mono text-xs text-muted-foreground"
                              />
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="self-start sm:shrink-0 sm:self-auto"
                                onClick={() => setActiveTab('library')}
                              >
                                <FolderOpenIcon aria-hidden="true" />
                                Video Library
                              </Button>
                            </div>
                          </div>
                          <p className="text-xs text-muted-foreground">
                            Upload new files or choose another saved video in the Video Library tab. Background color is ignored while streaming local media.
                          </p>
                        </div>
                      )}
                    </CardContent>
                  </Card>
                </TabsContent>

                <TabsContent value="library" className="space-y-5">
                  <Card className="gap-0 overflow-hidden p-0">
                    <CardHeader className="border-b border-separator bg-secondary/50 px-4 py-3">
                      <div className="space-y-0.5">
                        <CardTitle>Video library</CardTitle>
                        <CardDescription>
                          Upload a video or image to loop 24/7, or choose a saved file below.
                        </CardDescription>
                      </div>
                      <CardAction>
                        <div className="flex flex-wrap justify-start sm:justify-end">
                          <StatusPill
                            tone={sourceMode === 'local' ? 'info' : 'offline'}
                            label={sourceMode === 'local' ? 'Local video active' : 'Solid color active'}
                          />
                        </div>
                      </CardAction>
                    </CardHeader>

                    <CardContent className="space-y-5 p-4">
                      <div
                        onDragOver={(e) => {
                          e.preventDefault()
                          setDragActive(true)
                        }}
                        onDragLeave={() => setDragActive(false)}
                        onDrop={handleVideoDrop}
                        className={cn(
                          'flex flex-col items-center justify-center gap-2.5 rounded-[4px] border border-dashed p-5 text-center transition-colors',
                          dragActive
                            ? 'border-ring bg-accent/5'
                            : 'border-border bg-secondary/35',
                        )}
                      >
                        <input
                          ref={fileInputRef}
                          type="file"
                          accept=".mp4,.webm,.mkv,.mov,.gif,.png,.jpg,.jpeg,.webp,video/*,image/*"
                          className="hidden"
                          onChange={(e) => void handleVideoFile(e.target.files?.[0])}
                        />
                        <div className="flex size-10 items-center justify-center rounded-[3px] border border-separator bg-card">
                          <UploadIcon aria-hidden="true" className="size-4 text-foreground" />
                        </div>
                        <div className="space-y-0.5">
                          <p className="font-heading text-sm font-semibold text-foreground">
                            Drop a video or image here, or browse to upload
                          </p>
                          <p className="text-xs text-muted-foreground">
                            MP4, WebM, MKV, MOV, GIF, PNG, JPG, WEBP · Max{' '}
                            <span className="font-mono tabular-nums">
                              {videosQuery.data?.maxUploadMb ?? 100} MB
                            </span>{' '}
                            · Loops 24/7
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

                      {uploadedVideos.length > 0 && (
                        <div className="space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-muted-foreground">
                              Saved videos ({uploadedVideos.length})
                            </p>
                            {sourceMode === 'solid' && (
                              <span className="text-xs text-muted-foreground">
                                Selecting a video switches source to Local Video
                              </span>
                            )}
                          </div>
                          <div className="grid gap-2.5 sm:grid-cols-2">
                            {uploadedVideos.map((video) => {
                              const selected =
                                sourceMode === 'local' && form.customInput.trim() === video.path
                              return (
                                <div
                                  key={video.path}
                                  className={cn(
                                    'flex min-w-0 items-center gap-2.5 rounded-[3px] border p-2.5 text-xs transition-colors',
                                    selected
                                      ? 'border-primary bg-secondary/70'
                                      : 'border-separator bg-card hover:bg-secondary/40',
                                  )}
                                >
                                  <button
                                    type="button"
                                    onClick={() => {
                                      updateForm('customInput', video.path)
                                      setVideoModeOverride({ scope: accountScope, mode: 'local' })
                                    }}
                                    className="flex min-w-0 flex-1 items-center gap-2.5 rounded-[3px] text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                                  >
                                    <span
                                      className={cn(
                                        'flex size-7 shrink-0 items-center justify-center rounded-[3px] border',
                                        selected
                                          ? 'border-primary bg-primary text-primary-foreground'
                                          : 'border-separator bg-secondary text-muted-foreground',
                                      )}
                                    >
                                      {selected ? (
                                        <CheckIcon aria-hidden="true" className="size-3.5" />
                                      ) : (
                                        <FilmIcon aria-hidden="true" className="size-3.5" />
                                      )}
                                    </span>
                                    <span className="min-w-0 flex-1">
                                      <span className="flex items-center gap-1.5">
                                        <span className="truncate font-heading font-semibold text-foreground">
                                          {video.name}
                                        </span>
                                        {selected && <Badge variant="default">Active</Badge>}
                                      </span>
                                      <span className="block font-mono text-xs text-muted-foreground tabular-nums">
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
                                          variant="outline"
                                          disabled={deleteVideoMutation.isPending}
                                          aria-label={`Delete ${video.name}`}
                                          className="shrink-0 text-foreground hover:bg-destructive hover:text-danger-foreground"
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

                      <div className="space-y-1.5 border-t border-separator pt-4">
                        <Label htmlFor="stream-custom-input" className="text-[13px] font-semibold">
                          Selected Video Path
                        </Label>
                        <Input
                          id="stream-custom-input"
                          value={form.customInput}
                          readOnly
                          placeholder={DEFAULT_LOCAL_VIDEO}
                          className="font-mono text-xs text-muted-foreground"
                        />
                        <p className="text-xs text-muted-foreground">
                          Choose a saved video above or upload a new file. Background color is ignored while streaming a local video or image file.
                        </p>
                      </div>
                    </CardContent>
                  </Card>
                </TabsContent>
              </Tabs>

              {/* Single Canonical Sticky Unsaved Save Bar */}
              {(isDirty || saveConfigMutation.isPending || saveAndRestartMutation.isPending) && (
                <div
                  role="region"
                  aria-label="Unsaved stream settings"
                  className="sticky bottom-4 z-10 flex flex-wrap items-center justify-between gap-3 rounded-[4px] border border-border bg-card px-4 py-3 text-foreground shadow-lg"
                >
                  <div className="flex flex-wrap items-center gap-2.5">
                    <StatusPill tone="idle" label="Unsaved stream settings" />
                    <p className="text-xs font-medium text-muted-foreground">
                      {restartNeeded
                        ? 'Restart the active stream to apply changes.'
                        : 'Save to persist your configuration.'}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={handleDiscard}
                      disabled={busy}
                    >
                      <Undo2Icon aria-hidden="true" />
                      Discard
                    </Button>
                    <Button
                      type="submit"
                      variant={restartNeeded ? 'outline' : 'default'}
                      size="sm"
                      disabled={busy || !isDirty}
                    >
                      {saveConfigMutation.isPending ? (
                        <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
                      ) : (
                        <SaveIcon aria-hidden="true" />
                      )}
                      Save changes
                    </Button>
                    {restartNeeded && (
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
                    )}
                  </div>
                </div>
              )}
            </form>

            {/* Right Sticky Rail: Milestone Stats + Live Stream Logs */}
            <aside className="min-w-0 space-y-5 xl:sticky xl:top-20 xl:col-span-5">
              <Card className="gap-0 overflow-hidden p-0">
                <CardHeader className="border-b border-separator bg-secondary/50 px-4 py-3">
                  <div className="space-y-0.5">
                    <CardTitle className="flex items-center gap-2">
                      <ClockIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                      Total streamed &amp; milestones
                    </CardTitle>
                    <CardDescription>
                      Tracks cumulative live streaming hours across sessions toward 12h–1000h tiers.
                    </CardDescription>
                  </div>
                  <CardAction>
                    <Badge variant="outline" className="font-mono text-xs tabular-nums">
                      12h → 1000h
                    </Badge>
                  </CardAction>
                </CardHeader>
                <CardContent className="p-4">
                  <TotalStreamedText
                    isStreaming={isStreaming}
                    totalStreamMs={statusQuery.data.totalStreamMs}
                    dataUpdatedAt={statusQuery.dataUpdatedAt}
                  />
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
            </aside>
          </div>
        </>
      )}
      <UnsavedChangesDialog prompt={unsavedPrompt} />
    </div>
  )
}

