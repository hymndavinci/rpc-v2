import { useEffect, useMemo, useRef, useState } from 'react'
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

type OverrideEntry<T> = { value: T; baseline: T | undefined }
type TrackedOverrides = {
  [K in keyof MusicOverrides]?: OverrideEntry<NonNullable<MusicOverrides[K]>>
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
 * loop and autoplay. Each override records the server baseline value at the
 * time it was applied; as soon as the polled server value moves off that
 * baseline (either confirming the change or changing externally), the override
 * stops applying and can never resurrect on subsequent external changes.
 */
export function useMusicActions(status: MusicStatus | undefined, accountIndex: number | null) {
  const queryClient = useQueryClient()
  const [scopedOverrides, setScopedOverrides] = useState<{
    accountIndex: number | null
    values: TrackedOverrides
  }>({ accountIndex, values: {} })
  const timersRef = useRef<Set<number>>(new Set())

  const guildId = status?.activeGuildId ?? null

  useEffect(() => {
    const timers = timersRef.current
    return () => {
      for (const id of timers) window.clearTimeout(id)
      timers.clear()
    }
  }, [])

  const updateScoped = (
    targetAccount: number | null,
    updater: (prev: TrackedOverrides) => TrackedOverrides,
  ) => {
    setScopedOverrides((prev) => {
      if (prev.accountIndex !== targetAccount) {
        if (targetAccount !== accountIndex) return prev
        return { accountIndex: targetAccount, values: updater({}) }
      }
      return { accountIndex: targetAccount, values: updater(prev.values) }
    })
  }

  const clearOverridesFor = (targetAccount: number | null) => {
    setScopedOverrides((prev) =>
      prev.accountIndex === targetAccount ? { accountIndex: targetAccount, values: {} } : prev,
    )
  }

  const patchOverride = (patch: MusicOverrides, targetAccount: number | null = accountIndex) => {
    updateScoped(targetAccount, (prev) => {
      const next: TrackedOverrides = { ...prev }
      if (patch.volume !== undefined) {
        next.volume = { value: patch.volume, baseline: status?.volume }
      }
      if (patch.loop !== undefined) {
        next.loop = { value: patch.loop, baseline: status?.loop }
      }
      if (patch.autoplay !== undefined) {
        next.autoplay = { value: patch.autoplay, baseline: status?.autoplay }
      }
      if (patch.paused !== undefined) {
        next.paused = { value: patch.paused, baseline: status?.paused }
      }
      if (patch.isMuted !== undefined) {
        next.isMuted = { value: patch.isMuted, baseline: status?.isMuted }
      }
      if (patch.isDeafened !== undefined) {
        next.isDeafened = { value: patch.isDeafened, baseline: status?.isDeafened }
      }
      return next
    })
  }

  const clearOverrideKey = <K extends keyof MusicOverrides>(
    key: K,
    targetAccount: number | null,
    expectedValue?: MusicOverrides[K],
  ) => {
    updateScoped(targetAccount, (prev) => {
      const existing = prev[key]
      if (!existing) return prev
      if (expectedValue !== undefined && existing.value !== expectedValue) return prev
      const next: TrackedOverrides = { ...prev }
      delete next[key]
      return next
    })
  }

  const overrides = useMemo<MusicOverrides>(() => {
    if (scopedOverrides.accountIndex !== accountIndex) return {}
    const raw = scopedOverrides.values
    if (!status) {
      return {
        volume: raw.volume?.value,
        loop: raw.loop?.value,
        autoplay: raw.autoplay?.value,
        paused: raw.paused?.value,
        isMuted: raw.isMuted?.value,
        isDeafened: raw.isDeafened?.value,
      }
    }
    const next: MusicOverrides = {}
    if (raw.volume && status.volume === raw.volume.baseline && raw.volume.value !== status.volume) {
      next.volume = raw.volume.value
    }
    if (raw.loop && status.loop === raw.loop.baseline && raw.loop.value !== status.loop) {
      next.loop = raw.loop.value
    }
    if (
      raw.autoplay &&
      status.autoplay === raw.autoplay.baseline &&
      raw.autoplay.value !== status.autoplay
    ) {
      next.autoplay = raw.autoplay.value
    }
    if (raw.paused && status.paused === raw.paused.baseline && raw.paused.value !== status.paused) {
      next.paused = raw.paused.value
    }
    if (
      raw.isMuted &&
      status.isMuted === raw.isMuted.baseline &&
      raw.isMuted.value !== status.isMuted
    ) {
      next.isMuted = raw.isMuted.value
    }
    if (
      raw.isDeafened &&
      status.isDeafened === raw.isDeafened.baseline &&
      raw.isDeafened.value !== status.isDeafened
    ) {
      next.isDeafened = raw.isDeafened.value
    }
    return next
  }, [scopedOverrides, accountIndex, status])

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

  const join = useMutation({
    mutationFn: ({ guildId, channelId }: { guildId: string; channelId: string }) =>
      musicAction('join', { guildId, channelId }),
    onMutate: () => ({ targetAccount: accountIndex }),
    onSuccess: (_data, _vars, ctx) => {
      toast.success('Joined voice channel')
      refresh(ctx?.targetAccount ?? accountIndex)
    },
    onError: (error) => toast.danger(errorMessage(error, 'Could not join voice.')),
  })

  const leave = useMutation({
    mutationFn: (id: string) => musicAction('leave', { guildId: id }),
    onMutate: () => ({ targetAccount: accountIndex }),
    onSuccess: (_data, _vars, ctx) => {
      const target = ctx?.targetAccount ?? accountIndex
      clearOverridesFor(target)
      toast.success('Left voice channel')
      refresh(target)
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
    onMutate: () => ({ targetAccount: accountIndex }),
    onSuccess: (_data, _vars, ctx) => refresh(ctx?.targetAccount ?? accountIndex),
    onError: (error) => toast.danger(errorMessage(error, 'Could not skip track.')),
  })

  const previous = useMutation({
    mutationFn: (id: string) => musicAction('previous', { guildId: id }),
    onMutate: () => ({ targetAccount: accountIndex }),
    onSuccess: (_data, _vars, ctx) => refresh(ctx?.targetAccount ?? accountIndex),
    onError: (error) => toast.danger(errorMessage(error, 'No previous track available.')),
  })

  const pause = useMutation({
    mutationFn: (id: string) => musicAction('pause', { guildId: id }),
    onMutate: () => {
      const targetAccount = accountIndex
      patchOverride({ paused: true }, targetAccount)
      return { targetAccount }
    },
    onSuccess: (_data, _vars, ctx) => refresh(ctx?.targetAccount ?? accountIndex),
    onError: (error, _vars, ctx) => {
      clearOverrideKey('paused', ctx?.targetAccount ?? accountIndex, true)
      toast.danger(errorMessage(error, 'Could not pause playback.'))
    },
  })

  const resume = useMutation({
    mutationFn: (id: string) => musicAction('resume', { guildId: id }),
    onMutate: () => {
      const targetAccount = accountIndex
      patchOverride({ paused: false }, targetAccount)
      return { targetAccount }
    },
    onSuccess: (_data, _vars, ctx) => refresh(ctx?.targetAccount ?? accountIndex),
    onError: (error, _vars, ctx) => {
      clearOverrideKey('paused', ctx?.targetAccount ?? accountIndex, false)
      toast.danger(errorMessage(error, 'Could not resume playback.'))
    },
  })

  const stop = useMutation({
    mutationFn: (id: string) => musicAction('stop', { guildId: id }),
    onMutate: () => ({ targetAccount: accountIndex }),
    onSuccess: (_data, _vars, ctx) => {
      const target = ctx?.targetAccount ?? accountIndex
      clearOverridesFor(target)
      toast.success('Playback stopped')
      refresh(target)
    },
    onError: (error) => toast.danger(errorMessage(error, 'Could not stop playback.')),
  })

  const seek = useMutation({
    mutationFn: (amountMs: number) =>
      musicAction<{ position?: number }>('seek', { guildId, amount: Math.round(amountMs) }),
    onMutate: () => ({ targetAccount: accountIndex }),
    onSuccess: (_data, _vars, ctx) => refresh(ctx?.targetAccount ?? accountIndex),
    onError: (error) => toast.danger(errorMessage(error, 'Seek failed.')),
  })

  const setVolume = useMutation({
    mutationFn: (volume: number) => musicAction('volume', { guildId, volume }),
    onMutate: (volume) => {
      const targetAccount = accountIndex
      patchOverride({ volume }, targetAccount)
      return { targetAccount }
    },
    onError: (error, volume, ctx) => {
      clearOverrideKey('volume', ctx?.targetAccount ?? accountIndex, volume)
      toast.danger(errorMessage(error, 'Could not change volume.'))
    },
    onSuccess: (_data, _vars, ctx) => refresh(ctx?.targetAccount ?? accountIndex),
  })

  const toggleLoop = useMutation({
    mutationFn: ({ guildId: id, mode }: { guildId: string; mode?: LoopMode }) =>
      api.post<{ loop: LoopMode }>(
        '/api/music/loop',
        mode !== undefined ? { guildId: id, mode } : { guildId: id },
      ),
    onMutate: ({ mode }) => {
      const targetAccount = accountIndex
      const current = overrides.loop ?? status?.loop ?? 'none'
      patchOverride({ loop: mode ?? NEXT_LOOP[current] }, targetAccount)
      return { targetAccount }
    },
    onSuccess: (data, _vars, ctx) => {
      const target = ctx?.targetAccount ?? accountIndex
      patchOverride({ loop: data.loop }, target)
      toast.info(`Loop: ${data.loop}`)
      refresh(target)
    },
    onError: (error, _vars, ctx) => {
      clearOverrideKey('loop', ctx?.targetAccount ?? accountIndex)
      toast.danger(errorMessage(error, 'Could not change loop mode.'))
    },
  })

  const toggleAutoplay = useMutation({
    mutationFn: (id: string) =>
      api.post<{ autoplay: boolean }>('/api/music/autoplay', { guildId: id }),
    onMutate: () => {
      const targetAccount = accountIndex
      const current = overrides.autoplay ?? status?.autoplay ?? false
      patchOverride({ autoplay: !current }, targetAccount)
      return { targetAccount }
    },
    onSuccess: (data, _vars, ctx) => {
      const target = ctx?.targetAccount ?? accountIndex
      patchOverride({ autoplay: data.autoplay }, target)
      toast.info(`Autoplay ${data.autoplay ? 'on' : 'off'}`)
      refresh(target)
    },
    onError: (error, _vars, ctx) => {
      clearOverrideKey('autoplay', ctx?.targetAccount ?? accountIndex)
      toast.danger(errorMessage(error, 'Could not toggle autoplay.'))
    },
  })

  const toggleMute = useMutation({
    mutationFn: (id: string) =>
      api.post<{ muted: boolean }>('/api/music/mute', { guildId: id }),
    onMutate: () => {
      const targetAccount = accountIndex
      const current = overrides.isMuted ?? status?.isMuted ?? false
      patchOverride({ isMuted: !current }, targetAccount)
      return { targetAccount }
    },
    onSuccess: (data, _vars, ctx) => {
      const target = ctx?.targetAccount ?? accountIndex
      patchOverride({ isMuted: Boolean(data.muted) }, target)
      toast.info(data.muted ? 'Voice muted' : 'Voice unmuted')
      refresh(target)
    },
    onError: (error, _vars, ctx) => {
      clearOverrideKey('isMuted', ctx?.targetAccount ?? accountIndex)
      toast.danger(errorMessage(error, 'Could not toggle mute.'))
    },
  })

  const toggleDeaf = useMutation({
    mutationFn: (id: string) =>
      api.post<{ deafened: boolean }>('/api/music/deaf', { guildId: id }),
    onMutate: () => {
      const targetAccount = accountIndex
      const current = overrides.isDeafened ?? status?.isDeafened ?? false
      patchOverride({ isDeafened: !current }, targetAccount)
      return { targetAccount }
    },
    onSuccess: (data, _vars, ctx) => {
      const target = ctx?.targetAccount ?? accountIndex
      patchOverride({ isDeafened: Boolean(data.deafened) }, target)
      toast.info(data.deafened ? 'Voice deafened' : 'Voice undeafened')
      refresh(target)
    },
    onError: (error, _vars, ctx) => {
      clearOverrideKey('isDeafened', ctx?.targetAccount ?? accountIndex)
      toast.danger(errorMessage(error, 'Could not toggle deafen.'))
    },
  })

  return {
    overrides,
    preview: (patch: MusicOverrides) => patchOverride(patch, accountIndex),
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
