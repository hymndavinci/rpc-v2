import { useEffect, useState } from 'react'
import { Chip } from '@heroui/react'
import {
  HeadphoneOffIcon,
  HeadphonesIcon,
  LoaderCircleIcon,
  LogOutIcon,
  MicIcon,
  MicOffIcon,
  TriangleAlertIcon,
} from 'lucide-react'

import type { ChannelOption, GuildOption } from '@/api/music'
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
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

interface VoiceConnectionProps {
  connected: boolean
  guildName: string
  channelName: string
  guilds: GuildOption[]
  guildsPending: boolean
  channels: ChannelOption[]
  channelsPending: boolean
  channelsError: string | null
  selectedGuildId: string
  selectedChannelId: string
  joinPending: boolean
  leavePending: boolean
  joinError: string | null
  description?: string
  confirmLeave?: boolean
  confirmLeaveMessage?: string
  isMuted?: boolean
  isDeafened?: boolean
  mutePending?: boolean
  deafPending?: boolean
  onGuildChange: (guildId: string) => void
  onChannelChange: (channelId: string) => void
  onJoin: () => void
  onLeave: () => void
  onToggleMute?: () => void
  onToggleDeaf?: () => void
}

export function VoiceConnection({
  connected,
  guildName,
  channelName,
  guilds,
  guildsPending,
  channels,
  channelsPending,
  channelsError,
  selectedGuildId,
  selectedChannelId,
  joinPending,
  leavePending,
  joinError,
  description = 'Pick a server and voice channel to play music in.',
  confirmLeave = false,
  confirmLeaveMessage = 'Are you sure you want to leave the current voice channel?',
  isMuted = false,
  isDeafened = false,
  mutePending = false,
  deafPending = false,
  onGuildChange,
  onChannelChange,
  onJoin,
  onLeave,
  onToggleMute,
  onToggleDeaf,
}: VoiceConnectionProps) {
  const canJoin = selectedGuildId !== '' && selectedChannelId !== '' && !joinPending
  const [leaveDialogOpen, setLeaveDialogOpen] = useState(false)

  useEffect(() => {
    if (!connected) {
      setLeaveDialogOpen(false)
    }
  }, [connected])

  if (connected) {
    const leaveButton = (
      <Button
        size="sm"
        variant="outline"
        onClick={() => {
          if (confirmLeave) {
            setLeaveDialogOpen(true)
          } else {
            onLeave()
          }
        }}
        disabled={leavePending}
        aria-label="Leave voice channel"
      >
        {leavePending ? (
          <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
        ) : (
          <LogOutIcon aria-hidden="true" />
        )}
        Leave
      </Button>
    )

    return (
      <div className="flex flex-wrap items-center gap-3 rounded-lg border bg-card px-4 py-2.5">
        <span
          aria-hidden="true"
          className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-success-soft"
        >
          <HeadphonesIcon className="size-4 text-success" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium">{guildName}</p>
          <p className="truncate text-sm text-muted-foreground">{channelName || 'Voice channel'}</p>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <Chip color="success" variant="soft" size="sm">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-success" />
            Connected
          </Chip>
          {onToggleMute && (
            <Button
              size="sm"
              variant={isMuted ? 'destructive' : 'outline'}
              onClick={onToggleMute}
              disabled={mutePending}
              aria-pressed={isMuted}
              aria-label={isMuted ? 'Unmute voice' : 'Mute voice'}
              title={isMuted ? 'Unmute' : 'Mute'}
            >
              {mutePending ? (
                <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
              ) : isMuted ? (
                <MicOffIcon aria-hidden="true" />
              ) : (
                <MicIcon aria-hidden="true" />
              )}
              {isMuted ? 'Unmute' : 'Mute'}
            </Button>
          )}
          {onToggleDeaf && (
            <Button
              size="sm"
              variant={isDeafened ? 'destructive' : 'outline'}
              onClick={onToggleDeaf}
              disabled={deafPending}
              aria-pressed={isDeafened}
              aria-label={isDeafened ? 'Undeafen voice' : 'Deafen voice'}
              title={isDeafened ? 'Undeafen' : 'Deafen'}
            >
              {deafPending ? (
                <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
              ) : isDeafened ? (
                <HeadphoneOffIcon aria-hidden="true" />
              ) : (
                <HeadphonesIcon aria-hidden="true" />
              )}
              {isDeafened ? 'Undeafen' : 'Deafen'}
            </Button>
          )}
          {leaveButton}
          <AlertDialog open={leaveDialogOpen} onOpenChange={setLeaveDialogOpen}>
            <AlertDialogContent size="sm">
              <AlertDialogHeader>
                <AlertDialogMedia>
                  <TriangleAlertIcon aria-hidden="true" />
                </AlertDialogMedia>
                <AlertDialogTitle>Leave voice channel?</AlertDialogTitle>
                <AlertDialogDescription>{confirmLeaveMessage}</AlertDialogDescription>
              </AlertDialogHeader>
              <AlertDialogFooter>
                <AlertDialogCancel>Cancel</AlertDialogCancel>
                <AlertDialogAction
                  variant="destructive"
                  onClick={() => {
                    setLeaveDialogOpen(false)
                    onLeave()
                  }}
                  disabled={leavePending}
                >
                  {leavePending && (
                    <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
                  )}
                  Leave anyway
                </AlertDialogAction>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      </div>
    )
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Voice connection</CardTitle>
        <CardDescription>{description}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">Server</span>
            <Select
              value={selectedGuildId}
              onValueChange={onGuildChange}
              disabled={guildsPending || guilds.length === 0}
            >
              <SelectTrigger className="w-full" aria-label="Server">
                <SelectValue
                  placeholder={
                    guildsPending
                      ? 'Loading servers…'
                      : guilds.length === 0
                        ? 'No servers found'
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
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted-foreground">Voice channel</span>
            <Select
              value={selectedChannelId}
              onValueChange={onChannelChange}
              disabled={selectedGuildId === '' || channelsPending || channels.length === 0}
            >
              <SelectTrigger className="w-full" aria-label="Voice channel">
                <SelectValue
                  placeholder={
                    selectedGuildId === ''
                      ? 'Pick a server first'
                      : channelsPending
                        ? 'Loading channels…'
                        : channels.length === 0
                          ? 'No voice channels'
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
          </label>
        </div>

        {channelsError && (
          <p role="alert" className="text-sm text-destructive">
            Could not load voice channels: {channelsError}
          </p>
        )}

        {joinError && (
          <Alert variant="destructive" role="alert">
            <TriangleAlertIcon aria-hidden="true" />
            <AlertTitle>Join failed</AlertTitle>
            <AlertDescription>{joinError}</AlertDescription>
          </Alert>
        )}

        <Button onClick={onJoin} disabled={!canJoin} className="self-start">
          {joinPending && <LoaderCircleIcon aria-hidden="true" className="animate-spin" />}
          Join voice channel
        </Button>
      </CardContent>
    </Card>
  )
}
