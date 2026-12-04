import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { fetchGuilds, fetchVoiceChannels, musicKeys } from '@/api/music'
import { useSession } from '@/api/session'
import { ErrorState, TableSkeleton } from '@/components/commands/list-states'
import { PageHeader } from '@/components/commands/page-header'
import { VoiceConnection } from '@/components/music/voice-connection'
import { useTickingNow } from '@/components/music/use-ticking-now'
import { RecordingPanel } from '@/components/recorder/recording-panel'
import { RecordingsList } from '@/components/recorder/recordings-list'
import { useRecorderActions } from '@/components/recorder/use-recorder-actions'
import { useRecorderStatus } from '@/components/recorder/use-recorder-status'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { apiMessage } from '@/lib/errors'

/**
 * Voice recorder. Reuses the music page's guild → channel cascade for the
 * join flow and polls /api/recorder/status for session state and captures.
 */
export function RecorderPage() {
  const { data: session } = useSession()
  const activeAccount = session?.status === 'authenticated' ? session.data.activeAccount : null
  const statusQuery = useRecorderStatus(activeAccount)
  const actions = useRecorderActions(activeAccount)

  const [selectedGuildId, setSelectedGuildId] = useState('')
  const [selectedChannelId, setSelectedChannelId] = useState('')

  const prevAccountRef = useRef(activeAccount)
  useEffect(() => {
    if (prevAccountRef.current !== activeAccount) {
      prevAccountRef.current = activeAccount
      setSelectedGuildId('')
      setSelectedChannelId('')
    }
  }, [activeAccount])

  const status = statusQuery.data
  const connected = status?.isConnectedToVoice ?? false
  const activeGuildId = status?.activeGuildId ?? null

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

  // Interpolated recording clock: poll value advanced by local one-second ticks.
  const tickNow = useTickingNow(Boolean(status?.isRecording))
  const elapsedMs = status?.isRecording
    ? Math.max(0, status.recordingTime + (tickNow - statusQuery.dataUpdatedAt))
    : (status?.recordingTime ?? 0)

  if (statusQuery.isPending) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading recorder">
        <PageHeader title="Recorder" />
        <Skeleton className="h-48 w-full rounded-[4px]" />
        <TableSkeleton rows={4} label="Loading recordings" />
      </div>
    )
  }

  if (statusQuery.isError) {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Recorder"
          description="Join a voice channel, capture audio and replay saved recordings."
        />
        <ErrorState error={statusQuery.error} onRetry={() => void statusQuery.refetch()} />
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Recorder"
        description="Join a voice channel, capture audio and replay saved recordings."
      />

      <VoiceConnection
        connected={connected}
        guildName={status?.guildName ?? ''}
        channelName={status?.channelName ?? ''}
        guilds={guilds.data ?? []}
        guildsPending={guilds.isPending}
        channels={channels.data ?? []}
        channelsPending={channels.isPending}
        channelsError={channels.isError ? apiMessage(channels.error, 'Please try again.') : null}
        selectedGuildId={selectedGuildId}
        selectedChannelId={selectedChannelId}
        joinPending={actions.join.isPending}
        leavePending={actions.leave.isPending}
        isMuted={status?.isMuted ?? false}
        mutePending={actions.toggleMute.isPending}
        joinError={
          actions.join.error ? apiMessage(actions.join.error, 'Could not join voice.') : null
        }
        description="Pick a server and voice channel to record audio in."
        confirmLeave={Boolean(status?.isRecording)}
        confirmLeaveMessage="A recording is currently in progress. Leaving will stop and save the recording. Continue?"
        onGuildChange={(guildId) => {
          setSelectedGuildId(guildId)
          setSelectedChannelId('')
        }}
        onChannelChange={setSelectedChannelId}
        onJoin={() => {
          if (selectedGuildId === '' || selectedChannelId === '') return
          actions.join.mutate({ guildId: selectedGuildId, channelId: selectedChannelId })
        }}
        onLeave={() => {
          const guildId = activeGuildId ?? selectedGuildId
          if (guildId !== '') actions.leave.mutate(guildId)
        }}
        onToggleMute={() => {
          if (activeGuildId) actions.toggleMute.mutate(activeGuildId)
        }}
      />

      {!connected && guilds.isError && (
        <p
          role="alert"
          className="rounded-[3px] border border-destructive/40 bg-destructive/8 px-3.5 py-2.5 text-sm font-medium text-destructive"
        >
          Could not load servers: {apiMessage(guilds.error, 'Please try again.')}
        </p>
      )}

      {status !== undefined && (
        <RecordingPanel
          status={status}
          elapsedMs={elapsedMs}
          startPending={actions.start.isPending}
          stopPending={actions.stop.isPending}
          stopPlayPending={actions.stopPlay.isPending}
          filterPending={actions.updateFilter.isPending}
          onStart={() => {
            if (activeGuildId) {
              actions.start.mutate({
                guildId: activeGuildId,
                channelId: status?.channelId ?? undefined,
              })
            }
          }}
          onStop={() => {
            if (activeGuildId) actions.stop.mutate(activeGuildId)
          }}
          onStopPlay={() => {
            if (activeGuildId) actions.stopPlay.mutate(activeGuildId)
          }}
          onToggleIgnoreBots={(ignoreBots) => {
            actions.updateFilter.mutate({ ignoreBots })
          }}
          onToggleMuteUser={(member) => {
            actions.updateFilter.mutate({
              toggleMuteUserId: member.id,
              muted: !member.isManuallyMuted,
            })
          }}
          onClearMutedUsers={() => {
            actions.updateFilter.mutate({ mutedUserIds: [] })
          }}
        />
      )}

      <Card>
        <CardHeader>
          <CardTitle>Recordings</CardTitle>
          <CardDescription>
            {(status?.recordings ?? []).length > 0
              ? `${(status?.recordings ?? []).length} capture${(status?.recordings ?? []).length === 1 ? '' : 's'} saved, newest first.`
              : 'Finished captures will appear here.'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <RecordingsList
            recordings={status?.recordings ?? []}
            canPlay={activeGuildId !== null && !status?.isRecording}
            actionPending={actions.play.isPending || actions.remove.isPending}
            onPlay={(filename) => {
              if (activeGuildId) actions.play.mutate({ guildId: activeGuildId, filename })
            }}
            onDelete={(filename) => actions.remove.mutate(filename)}
          />
        </CardContent>
      </Card>
    </div>
  )
}
