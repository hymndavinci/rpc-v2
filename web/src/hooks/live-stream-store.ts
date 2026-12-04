import { useSyncExternalStore } from 'react'

export type LiveStreamState = 'live' | 'connecting' | 'polling'

let streamState: LiveStreamState = 'connecting'
const listeners = new Set<() => void>()

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function getLiveStreamState(): LiveStreamState {
  return streamState
}

export function setLiveStreamState(next: LiveStreamState): void {
  if (streamState === next) return
  streamState = next
  for (const listener of listeners) {
    listener()
  }
}

export function isLiveStreamConnected(): boolean {
  return streamState === 'live'
}

export function useLiveStreamState(): LiveStreamState {
  return useSyncExternalStore(subscribe, getLiveStreamState, getLiveStreamState)
}
