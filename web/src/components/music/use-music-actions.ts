import { useEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from '@heroui/react'

import { api } from '@/api/client'
import { musicAction, musicKeys, type LoopMode, type MusicStatus } from '@/api/music'
import { friendlyErrorMessage } from '@/lib/errors'

export interface MusicOverrides {
  volume?: number
  loop?: LoopMode
  autoplay?: boolean
  paused?: boolean
  isMuted?: boolean
  isDeafened?: boolean
}

const NEXT_LOOP: Record<LoopMode, LoopMode> = {
  none: 'track',
  track: 'queue',
  queue: 'none',
}

function errorMessage(error: unknown, fallback: string): string {
  return friendlyErrorMessage(error, fallback)
}

/**
 * All playback mutations plus lightweight optimistic state for volume,
 * loop and autoplay. Overrides are cleared as soon as a status poll
 * confirms the server-side value; failures roll them back.
 */
export function useMusicActions(status: MusicStatus | undefined, accountIndex: number | null) {
  const queryClient = useQueryClient()
  const [overrides, setOverrides] = useState<MusicOverrides>({})
  const timersRef = useRef<Set<number>>(new Set())
  const prevAccountRef = useRef(accountIndex)

  const guildId = status?.activeGuildId ?? null

  useEffect(() => {
    const timers = timersRef.current
    return () => {
      for (const id of timers) window.clearTimeout(id)
      timers.clear()
    }
  }, [])

  useEffect(() => {
    if (prevAccountRef.current !== accountIndex) {
      prevAccountRef.current = accountIndex
      setOverrides({})
    }
  }, [accountIndex])

  const refresh = (targetAccount: number | null = accountIndex) => {
    void queryClient.invalidateQueries({ queryKey: musicKeys.status(targetAccount) })
  }

  const scheduleRefresh = (delayMs: number, targetAccount: number | null = accountIndex) => {
    const id = window.setTimeout(() => {
      timersRef.current.delete(id)
      refresh(targetAccount)
    }, delayMs)
    timersRef.current.add(id)
  }

  const patchOverride = (patch: MusicOverrides) => {
    setOverrides((prev) => ({ ...prev, ...patch }))
  }

  // Drop an override once polling confirms it landed on the server.
  useEffect(() => {
    if (!status) return
    setOverrides((prev) => {
      let changed = false
      const next = { ...prev }
      if (next.volume !== undefined && next.volume === status.volume) {
        delete next.volume
        changed = true
      }
      if (next.loop !== undefined && next.loop === status.loop) {
        delete next.loop
        changed = true
      }
      if (next.autoplay !== undefined && next.autoplay === status.autoplay) {
        delete next.autoplay
        changed = true
      }
      if (next.paused !== undefined && next.paused === status.paused) {
        delete next.paused
        changed = true
      }
      if (next.isMuted !== undefined && next.isMuted === status.isMuted) {
        delete next.isMuted
        changed = true
      }
      if (next.isDeafened !== undefined && next.isDeafened === status.isDeafened) {
        delete next.isDeafened
        changed = true
      }
      return changed ? next : prev
    })
  }, [status])

  const join = useMutation({
    mutationFn: ({ guildId, channelId }: { guildId: string; channelId: string }) =>
      musicAction('join', { guildId, channelId }),
    onSuccess: () => {
      toast.success('Joined voice channel')
      refresh()
    },
    onError: (error) => toast.danger(errorMessage(error, 'Could not join voice.')),
  })

  const leave = useMutation({
    mutationFn: (id: string) => musicAction('leave', { guildId: id }),
    onSuccess: () => {
      setOverrides({})
      toast.success('Left voice channel')
      refresh()
    },
    onError: (error) => toast.danger(errorMessage(error, 'Could not leave voice.')),
  })

  const play = useMutation({
    mutationFn: (query: string) => musicAction('play', { guildId, query }),
    onMutate: () => ({ targetAccount: accountIndex }),
    onSuccess: (_data, _vars, context) => {
      const targetAccount = context?.targetAccount ?? accountIndex
      refresh(targetAccount)
      scheduleRefresh(800, targetAccount)
    },
  })

  const skip = useMutation({
    mutationFn: (id: string) => musicAction('skip', { guildId: id }),
    onSuccess: () => refresh(),
    onError: (error) => toast.danger(errorMessage(error, 'Could not skip track.')),
  })

  const previous = useMutation({
    mutationFn: (id: string) => musicAction('previous', { guildId: id }),
    onSuccess: () => refresh(),
    onError: (error) => toast.danger(errorMessage(error, 'No previous track available.')),
  })

  const pause = useMutation({
    mutationFn: (id: string) => musicAction('pause', { guildId: id }),
    onMutate: () => patchOverride({ paused: true }),
    onSuccess: () => refresh(),
    onError: (error) => {
      setOverrides((prev) => ({ ...prev, paused: undefined }))
      toast.danger(errorMessage(error, 'Could not pause playback.'))
    },
  })

  const resume = useMutation({
    mutationFn: (id: string) => musicAction('resume', { guildId: id }),
    onMutate: () => patchOverride({ paused: false }),
    onSuccess: () => refresh(),
    onError: (error) => {
      setOverrides((prev) => ({ ...prev, paused: undefined }))
      toast.danger(errorMessage(error, 'Could not resume playback.'))
    },
  })

  const stop = useMutation({
    mutationFn: (id: string) => musicAction('stop', { guildId: id }),
    onSuccess: () => {
      setOverrides({})
      toast.success('Playback stopped')
      refresh()
    },
    onError: (error) => toast.danger(errorMessage(error, 'Could not stop playback.')),
  })

  const seek = useMutation({
    mutationFn: (amountMs: number) =>
      musicAction<{ position?: number }>('seek', { guildId, amount: Math.round(amountMs) }),
    onSuccess: () => refresh(),
    onError: (error) => toast.danger(errorMessage(error, 'Seek failed.')),
  })

  const setVolume = useMutation({
    mutationFn: (volume: number) => musicAction('volume', { guildId, volume }),
    onMutate: (volume) => patchOverride({ volume }),
    onError: (error, volume) => {
      setOverrides((prev) => (prev.volume === volume ? { ...prev, volume: undefined } : prev))
      toast.danger(errorMessage(error, 'Could not change volume.'))
    },
    onSuccess: () => refresh(),
  })

  const toggleLoop = useMutation({
    mutationFn: ({ guildId: id, mode }: { guildId: string; mode?: LoopMode }) =>
      api.post<{ loop: LoopMode }>(
        '/api/music/loop',
        mode !== undefined ? { guildId: id, mode } : { guildId: id },
      ),
    onMutate: ({ mode }) => {
      const current = overrides.loop ?? status?.loop ?? 'none'
      patchOverride({ loop: mode ?? NEXT_LOOP[current] })
    },
    onSuccess: (data) => {
      patchOverride({ loop: data.loop })
      toast.info(`Loop: ${data.loop}`)
      refresh()
    },
    onError: (error) => {
      setOverrides((prev) => ({ ...prev, loop: undefined }))
      toast.danger(errorMessage(error, 'Could not change loop mode.'))
    },
  })

  const toggleAutoplay = useMutation({
    mutationFn: (id: string) =>
      api.post<{ autoplay: boolean }>('/api/music/autoplay', { guildId: id }),
    onMutate: () => {
      const current = overrides.autoplay ?? status?.autoplay ?? false
      patchOverride({ autoplay: !current })
    },
    onSuccess: (data) => {
      patchOverride({ autoplay: data.autoplay })
      toast.info(`Autoplay ${data.autoplay ? 'on' : 'off'}`)
      refresh()
    },
    onError: (error) => {
      setOverrides((prev) => ({ ...prev, autoplay: undefined }))
      toast.danger(errorMessage(error, 'Could not toggle autoplay.'))
    },
  })

  const toggleMute = useMutation({
    mutationFn: (id: string) =>
      api.post<{ muted: boolean }>('/api/music/mute', { guildId: id }),
    onMutate: () => {
      const current = overrides.isMuted ?? status?.isMuted ?? false
      patchOverride({ isMuted: !current })
    },
    onSuccess: (data) => {
      patchOverride({ isMuted: Boolean(data.muted) })
      toast.info(data.muted ? 'Voice muted' : 'Voice unmuted')
      refresh()
    },
    onError: (error) => {
      setOverrides((prev) => ({ ...prev, isMuted: undefined }))
      toast.danger(errorMessage(error, 'Could not toggle mute.'))
    },
  })

  const toggleDeaf = useMutation({
    mutationFn: (id: string) =>
      api.post<{ deafened: boolean }>('/api/music/deaf', { guildId: id }),
    onMutate: () => {
      const current = overrides.isDeafened ?? status?.isDeafened ?? false
      patchOverride({ isDeafened: !current })
    },
    onSuccess: (data) => {
      patchOverride({ isDeafened: Boolean(data.deafened) })
      toast.info(data.deafened ? 'Voice deafened' : 'Voice undeafened')
      refresh()
    },
    onError: (error) => {
      setOverrides((prev) => ({ ...prev, isDeafened: undefined }))
      toast.danger(errorMessage(error, 'Could not toggle deafen.'))
    },
  })

  return {
    overrides,
    preview: patchOverride,
    join,
    leave,
    play,
    skip,
    previous,
    pause,
    resume,
    stop,
    seek,
    setVolume,
    toggleLoop,
    toggleAutoplay,
    toggleMute,
    toggleDeaf,
  }
}
