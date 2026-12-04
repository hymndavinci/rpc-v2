import { useSyncExternalStore } from 'react'

import {
  applyTheme,
  applyThemeClass,
  getStoredThemePreference,
  initTheme,
  resolveTheme,
  toggleTheme,
  type Theme,
  type ThemePreference,
} from '@/lib/theme'

const listeners = new Set<() => void>()

function emit() {
  for (const listener of listeners) listener()
}

if (typeof window !== 'undefined') {
  initTheme()
  const media = window.matchMedia?.('(prefers-color-scheme: dark)')
  media?.addEventListener('change', () => {
    if (getStoredThemePreference() === 'system') {
      applyThemeClass('system')
      emit()
    }
  })
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function setTheme(preference: ThemePreference) {
  applyTheme(preference)
  emit()
}

export function toggleThemeAction() {
  toggleTheme()
  emit()
}

/** Resolved active theme ('light' | 'dark'). */
export function useTheme(): Theme {
  return useSyncExternalStore(
    subscribe,
    () => resolveTheme(getStoredThemePreference()),
    () => 'light',
  )
}

/** Stored theme preference ('light' | 'dark' | 'system'). */
export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(subscribe, getStoredThemePreference, () => 'system')
}
