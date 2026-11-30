import { useSyncExternalStore } from 'react'

import {
  applyBackground,
  getStoredBackground,
  type BackgroundId,
} from '@/lib/theme'

let currentBackground: BackgroundId = getStoredBackground()
const listeners = new Set<() => void>()

function emitChange(background: BackgroundId) {
  currentBackground = background
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function getSnapshot(): BackgroundId {
  return currentBackground
}

export function setBackgroundAction(background: BackgroundId) {
  applyBackground(background)
  emitChange(background)
}

export function useBackground(): BackgroundId {
  return useSyncExternalStore(subscribe, getSnapshot)
}
