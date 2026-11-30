import { useSyncExternalStore } from 'react'

import {
  applyTheme,
  applyThemeClass,
  getStoredThemePreference,
  resolveTheme,
  toggleTheme,
  type Theme,
  type ThemePreference,
} from '@/lib/theme'

let currentPreference: ThemePreference = getStoredThemePreference()
let currentResolved: Theme = resolveTheme(currentPreference)
const listeners = new Set<() => void>()

// Ensure DOM class matches immediately when stored preference is 'system'.
if (typeof document !== 'undefined') {
  currentResolved = applyThemeClass(currentPreference)
}

function notify() {
  listeners.forEach((listener) => listener())
}

function emitChange(preference: ThemePreference) {
  currentPreference = preference
  currentResolved = resolveTheme(preference)
  notify()
}

if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
  const mql = window.matchMedia('(prefers-color-scheme: dark)')
  const handleMediaChange = () => {
    if (currentPreference !== 'system') return
    currentResolved = applyThemeClass('system')
    notify()
  }
  if (typeof mql.addEventListener === 'function') {
    mql.addEventListener('change', handleMediaChange)
  }
}

export function setTheme(theme: ThemePreference) {
  applyTheme(theme)
  emitChange(theme)
}

export function toggleThemeAction() {
  emitChange(toggleTheme())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function getResolvedSnapshot(): Theme {
  return currentResolved
}

function getPreferenceSnapshot(): ThemePreference {
  return currentPreference
}

/** Resolved active theme ('light' | 'dark'), backward-compatible for all callers. */
export function useTheme(): Theme {
  return useSyncExternalStore(subscribe, getResolvedSnapshot)
}

/** Stored user preference ('light' | 'dark' | 'system'). */
export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(subscribe, getPreferenceSnapshot)
}
