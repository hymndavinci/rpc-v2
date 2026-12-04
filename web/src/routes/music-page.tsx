import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { toast } from '@heroui/react'
import { TriangleAlertIcon } from 'lucide-react'

import { fetchGuilds, fetchVoiceChannels, musicKeys, type LoopMode } from '@/api/music'
import { useSession } from '@/api/session'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { MusicSkeleton } from '@/components/music/music-skeleton'
import { MusicStatusError } from '@/components/music/music-status-error'
import { NowPlaying } from '@/components/music/now-playing'
import { PlayerControls } from '@/components/music/player-controls'
import { PlaylistsDialog } from '@/components/music/playlists-dialog'
import { QueuePanel } from '@/components/music/queue-panel'
import { VoiceConnection } from '@/components/music/voice-connection'
import { clamp } from '@/components/music/format'
import { useTickingNow } from '@/components/music/use-ticking-now'
import { useMusicActions } from '@/components/music/use-music-actions'
import { useMusicStatus } from '@/components/music/use-music-status'
import { useDocumentHidden } from '@/hooks/use-document-hidden'
import { apiMessage } from '@/lib/errors'

export function MusicPage() {
  const { data: session } = useSession()
  const activeAccount = session?.status === 'authenticated' ? session.data.activeAccount : null
  const hidden = useDocumentHidden()
  const statusQuery = useMusicStatus(hidden, activeAccount)
  const status = statusQuery.data
  const actions = useMusicActions(status, activeAccount)

  const [selectedGuildId, setSelectedGuildId] = useState('')
  const [selectedChannelId, setSelectedChannelId] = useState('')
  const [seekPreview, setSeekPreview] = useState<number | null>(null)
  const [playError, setPlayError] = useState<string | null>(null)

  const prevAccountRef = useRef(activeAccount)
  useEffect(() => {
    if (prevAccountRef.current !== activeAccount) {
      prevAccountRef.current = activeAccount
      setSelectedGuildId('')
      setSelectedChannelId('')
      setSeekPreview(null)
      setPlayError(null)
    }
  }, [activeAccount])

  const connected = status?.isConnectedToVoice ?? false

  const guilds = useQuery({
    queryKey: musicKeys.guilds(activeAccount),
    queryFn: fetchGuilds,
    enabled: !connected,
  })

  const channels = useQuery({
    queryKey: musicKeys.channels(activeAccount, selectedGuildId),
    queryFn: () => fetchVoiceChannels(selectedGuildId),
    enabled: !connected && selectedGuildId !== '',
  })

  const effectivePaused = actions.overrides.paused ?? status?.paused ?? false
  const activelyPlaying = Boolean(status?.isPlaying && !effectivePaused)
  const currentLoop = actions.overrides.loop ?? status?.loop ?? 'none'
  const hasTrack = status?.nowPlaying !== null && status?.nowPlaying !== undefined

  // Interpolated playhead: poll position advanced by local one-second ticks.
  const now = useTickingNow(activelyPlaying)
  const duration = status?.duration ?? 0
  const elapsed = activelyPlaying ? Math.max(0, now - statusQuery.dataUpdatedAt) : 0
  const displayPosition = activelyPlaying
    ? Math.min((status?.position ?? 0) + elapsed, duration || Infinity)
    : (status?.position ?? 0)

  const displayPositionRef = useRef(displayPosition)
  useEffect(() => {
    displayPositionRef.current = displayPosition
  }, [displayPosition])

  const seekTimer = useRef<number | null>(null)
  const volumeTimer = useRef<number | null>(null)

  useEffect(
    () => () => {
      if (seekTimer.current !== null) window.clearTimeout(seekTimer.current)
      if (volumeTimer.current !== null) window.clearTimeout(volumeTimer.current)
    },
    [],
  )

  // Seek commits are debounced so arrow-key nudges do not spam the API.
  const handleSeekCommit = (targetMs: number) => {
    setSeekPreview(targetMs)
    if (seekTimer.current !== null) window.clearTimeout(seekTimer.current)
    seekTimer.current = window.setTimeout(() => {
      seekTimer.current = null
      const amount = targetMs - displayPositionRef.current
      if (Math.abs(amount) < 500) {
        setSeekPreview(null)
        return
      }
      actions.seek.mutate(amount, { onSettled: () => setSeekPreview(null) })
    }, 350)
  }

  // Volume updates optimistically on every change; the POST trails behind.
  const handleVolumeChange = (volume: number) => {
    actions.preview({ volume })
    if (volumeTimer.current !== null) window.clearTimeout(volumeTimer.current)
    volumeTimer.current = window.setTimeout(() => {
      volumeTimer.current = null
      actions.setVolume.mutate(clamp(volume, 0, 100))
    }, 250)
  }

  const guildId = connected ? (status?.activeGuildId ?? null) : null

  const handleSelectLoop = (target: LoopMode) => {
    if (!guildId || !hasTrack || actions.toggleLoop.isPending || target === currentLoop) return
    actions.toggleLoop.mutate({ guildId, mode: target })
  }

  return (
    <div className="flex flex-col gap-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-foreground">Music</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Queue tracks and control playback for your active account.
          </p>
        </div>
        <PlaylistsDialog activeGuildId={guildId} activeAccount={activeAccount} />
      </header>

      {statusQuery.isError ? (
        <MusicStatusError
          message={apiMessage(statusQuery.error, 'The player status could not be loaded.')}
          onRetry={() => void statusQuery.refetch()}
        />
      ) : statusQuery.isPending ? (
        <MusicSkeleton />
      ) : (
        <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div className="flex min-w-0 flex-col gap-3">
            {!connected && guilds.isError && (
              <Alert variant="destructive" role="alert">
                <TriangleAlertIcon aria-hidden="true" />
                <AlertTitle>Could not load servers</AlertTitle>
                <AlertDescription>
                  {apiMessage(guilds.error, 'Please try again.')}
                </AlertDescription>
              </Alert>
            )}

            <VoiceConnection
              connected={connected}
              guildName={status?.guildName ?? ''}
              channelName={status?.channelName ?? ''}
              guilds={guilds.data ?? []}
              guildsPending={guilds.isPending}
              channels={channels.data ?? []}
              channelsPending={channels.isPending}
              channelsError={
                channels.isError ? apiMessage(channels.error, 'Please try again.') : null
              }
              selectedGuildId={selectedGuildId}
              selectedChannelId={selectedChannelId}
              joinPending={actions.join.isPending}
              leavePending={actions.leave.isPending}
              joinError={
                actions.join.error ? apiMessage(actions.join.error, 'Could not join voice.') : null
              }
              isMuted={actions.overrides.isMuted ?? status?.isMuted ?? false}
              isDeafened={actions.overrides.isDeafened ?? status?.isDeafened ?? false}
              mutePending={actions.toggleMute.isPending}
              deafPending={actions.toggleDeaf.isPending}
              onGuildChange={(id) => {
                setSelectedGuildId(id)
                setSelectedChannelId('')
              }}
              onChannelChange={setSelectedChannelId}
              onJoin={() => {
                if (selectedGuildId === '' || selectedChannelId === '') return
                actions.join.mutate({ guildId: selectedGuildId, channelId: selectedChannelId })
              }}
              onLeave={() => {
                if (guildId) actions.leave.mutate(guildId)
              }}
              onToggleMute={() => {
                if (guildId) actions.toggleMute.mutate(guildId)
              }}
              onToggleDeaf={() => {
                if (guildId) actions.toggleDeaf.mutate(guildId)
              }}
            />

            {status && (
              <NowPlaying
                status={status}
                connected={connected}
                effectivePaused={effectivePaused}
                displayPosition={displayPosition}
                seekPreview={seekPreview}
                effectiveVolume={actions.overrides.volume ?? clamp(status.volume, 0, 100)}
                skipPending={actions.skip.isPending}
                previousPending={actions.previous.isPending}
                pausePending={actions.pause.isPending || actions.resume.isPending}
                stopPending={actions.stop.isPending}
                onSeekPreview={setSeekPreview}
                onSeekCommit={handleSeekCommit}
                onVolumeChange={handleVolumeChange}
                onSkip={() => guildId && actions.skip.mutate(guildId)}
                onPrevious={() => guildId && actions.previous.mutate(guildId)}
                onTogglePause={() => {
                  if (!guildId) return
                  if (effectivePaused) actions.resume.mutate(guildId)
                  else actions.pause.mutate(guildId)
                }}
                onStop={() => guildId && actions.stop.mutate(guildId)}
              />
            )}

            <PlayerControls
              connected={connected}
              loop={currentLoop}
              autoplay={actions.overrides.autoplay ?? status?.autoplay ?? false}
              hasTrack={hasTrack}
              playPending={actions.play.isPending}
              loopPending={actions.toggleLoop.isPending}
              playError={playError}
              onPlay={async (query) => {
                setPlayError(null)
                try {
                  await actions.play.mutateAsync(query)
                  toast.success(hasTrack ? 'Added to queue' : 'Playing track')
                  return true
                } catch (error) {
                  setPlayError(apiMessage(error, 'Playback failed. Check the voice session.'))
                  return false
                }
              }}
              onSelectLoop={handleSelectLoop}
              onToggleAutoplay={() => guildId && hasTrack && actions.toggleAutoplay.mutate(guildId)}
            />
          </div>

          <div className="top-16 lg:sticky lg:self-start">
            <QueuePanel queue={status?.queue ?? []} history={status?.history ?? null} />
          </div>
        </div>
      )}
    </div>
  )
}
