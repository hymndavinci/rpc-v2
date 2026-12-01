import { useEffect, useRef } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from '@heroui/react'

import { recorderAction, recorderQueryKey } from '@/api/recorder'
import { friendlyErrorMessage } from '@/lib/errors'

function errorMessage(error: unknown, fallback: string): string {
  return friendlyErrorMessage(error, fallback)
}

/** All recorder mutations invalidate the shared status poll. */
export function useRecorderActions(accountIndex: number | null) {
  const queryClient = useQueryClient()
  const timersRef = useRef<Set<number>>(new Set())

  useEffect(() => {
    const timers = timersRef.current
    return () => {
      for (const id of timers) window.clearTimeout(id)
      timers.clear()
    }
  }, [])

  const refresh = (targetAccount: number | null = accountIndex) => {
    void queryClient.invalidateQueries({ queryKey: recorderQueryKey(targetAccount) })
  }

  const scheduleRefresh = (delayMs: number, targetAccount: number | null = accountIndex) => {
    const id = window.setTimeout(() => {
      timersRef.current.delete(id)
      refresh(targetAccount)
    }, delayMs)
    timersRef.current.add(id)
  }

  const join = useMutation({
    mutationFn: (ids: { guildId: string; channelId: string }) =>
      recorderAction('join', { guildId: ids.guildId, channelId: ids.channelId }),
    onMutate: () => ({ targetAccount: accountIndex }),
    onSuccess: (_data, _vars, context) => {
      const targetAccount = context?.targetAccount ?? accountIndex
      toast.success('Joined voice channel')
      refresh(targetAccount)
      scheduleRefresh(800, targetAccount)
    },
    onError: (error) => toast.danger(errorMessage(error, 'Could not join the voice channel.')),
  })

  const leave = useMutation({
    mutationFn: (guildId: string) => recorderAction('leave', { guildId }),
    onMutate: () => ({ targetAccount: accountIndex }),
    onSuccess: (_data, _vars, context) => {
      const targetAccount = context?.targetAccount ?? accountIndex
      toast.success('Left voice channel')
      refresh(targetAccount)
    },
    onError: (error) => toast.danger(errorMessage(error, 'Could not leave the voice channel.')),
  })

  const start = useMutation({
    mutationFn: (vars: { guildId: string; channelId?: string }) =>
      recorderAction('start', {
        guildId: vars.guildId,
        ...(vars.channelId ? { channelId: vars.channelId } : {}),
      }),
    onMutate: () => ({ targetAccount: accountIndex }),
    onSuccess: (_data, _vars, context) => {
      const targetAccount = context?.targetAccount ?? accountIndex
      toast.success('Recording started')
      refresh(targetAccount)
      scheduleRefresh(800, targetAccount)
    },
    onError: (error) => toast.danger(errorMessage(error, 'Could not start recording.')),
  })

  const stop = useMutation({
    mutationFn: (guildId: string) => recorderAction('stop', { guildId }),
    onMutate: () => ({ targetAccount: accountIndex }),
    onSuccess: (_data, _vars, context) => {
      const targetAccount = context?.targetAccount ?? accountIndex
      toast.success('Recording stopped and saved')
      refresh(targetAccount)
      scheduleRefresh(800, targetAccount)
    },
    onError: (error) => toast.danger(errorMessage(error, 'Could not stop recording.')),
  })

  const play = useMutation({
    mutationFn: (vars: { guildId: string; filename: string }) =>
      recorderAction('play', { guildId: vars.guildId, filename: vars.filename }),
    onMutate: () => ({ targetAccount: accountIndex }),
    onSuccess: (_data, _vars, context) => {
      const targetAccount = context?.targetAccount ?? accountIndex
      toast.success('Playing recording in voice')
      refresh(targetAccount)
    },
    onError: (error) => toast.danger(errorMessage(error, 'Could not play the recording.')),
  })

  const stopPlay = useMutation({
    mutationFn: (guildId: string) => recorderAction('stopplay', { guildId }),
    onMutate: () => ({ targetAccount: accountIndex }),
    onSuccess: (_data, _vars, context) => {
      const targetAccount = context?.targetAccount ?? accountIndex
      toast.success('Playback stopped')
      refresh(targetAccount)
    },
    onError: (error) => toast.danger(errorMessage(error, 'Could not stop playback.')),
  })

  const remove = useMutation({
    mutationFn: (filename: string) => recorderAction('delete', { filename }),
    onMutate: () => ({ targetAccount: accountIndex }),
    onSuccess: (_data, _vars, context) => {
      const targetAccount = context?.targetAccount ?? accountIndex
      toast.success('Recording deleted')
      refresh(targetAccount)
    },
    onError: (error) => toast.danger(errorMessage(error, 'Could not delete the recording.')),
  })

  const updateFilter = useMutation({
    mutationFn: (patch: {
      ignoreBots?: boolean
      mutedUserIds?: string[]
      toggleMuteUserId?: string
      muted?: boolean
    }) => recorderAction('filter', patch),
    onMutate: () => ({ targetAccount: accountIndex }),
    onSuccess: (_data, _vars, context) => {
      const targetAccount = context?.targetAccount ?? accountIndex
      refresh(targetAccount)
    },
    onError: (error) =>
      toast.danger(errorMessage(error, 'Could not update recorder audio filter.')),
  })

  const toggleMute = useMutation({
    mutationFn: (guildId: string) => recorderAction('mute', { guildId }),
    onMutate: () => ({ targetAccount: accountIndex }),
    onSuccess: (_data, _vars, context) => {
      const targetAccount = context?.targetAccount ?? accountIndex
      refresh(targetAccount)
    },
    onError: (error) =>
      toast.danger(errorMessage(error, 'Could not toggle recorder mute state.')),
  })

  return { join, leave, start, stop, play, stopPlay, remove, updateFilter, toggleMute }
}
