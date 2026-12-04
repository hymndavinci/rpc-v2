const STORAGE_KEY = 'bjc_theme'
const LEGACY_STORAGE_KEY = 'hymn_theme'
export const BACKGROUND_STORAGE_KEY = 'bjc_bg'

export type Theme = 'light' | 'dark'
export type ThemePreference = 'light' | 'dark' | 'system'
export type BackgroundId = 'plain'

export const BACKGROUNDS: { id: BackgroundId; label: string }[] = [
  { id: 'plain', label: 'Plain' },
]

export function getSystemTheme(): Theme {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light'
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function getStoredThemePreference(): ThemePreference {
  try {
    const raw = localStorage.getItem(STORAGE_KEY) ?? localStorage.getItem(LEGACY_STORAGE_KEY)
    if (raw === 'light' || raw === 'dark' || raw === 'system') return raw
  } catch {
    // storage unavailable
  }
  return 'system'
}

export function resolveTheme(preference: ThemePreference = getStoredThemePreference()): Theme {
  return preference === 'system' ? getSystemTheme() : preference
}

export function getStoredTheme(): Theme {
  return resolveTheme(getStoredThemePreference())
}

export function applyThemeClass(preference: ThemePreference = getStoredThemePreference()): Theme {
  const resolved = resolveTheme(preference)
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('dark', resolved === 'dark')
    delete document.documentElement.dataset.bg
  }
  return resolved
}

export function initTheme(): Theme {
  try {
    localStorage.removeItem(BACKGROUND_STORAGE_KEY)
    localStorage.removeItem('hymn_bg')
  } catch {
    // storage unavailable
  }
  return applyThemeClass(getStoredThemePreference())
}

export function applyTheme(preference: ThemePreference): Theme {
  try {
    localStorage.setItem(STORAGE_KEY, preference)
  } catch {
    // storage unavailable
  }
  return applyThemeClass(preference)
}

export function toggleTheme(): Theme {
  const next: Theme = resolveTheme() === 'dark' ? 'light' : 'dark'
  return applyTheme(next)
}

export function getStoredBackground(): BackgroundId {
  return 'plain'
}

export function applyBackground(_background: BackgroundId) {
  if (typeof document !== 'undefined') {
    delete document.documentElement.dataset.bg
  }
  try {
    localStorage.removeItem(BACKGROUND_STORAGE_KEY)
    localStorage.removeItem('hymn_bg')
  } catch {
    // storage unavailable
  }
}
