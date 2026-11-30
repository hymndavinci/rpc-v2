const STORAGE_KEY = 'hymn_theme'
export const BACKGROUND_STORAGE_KEY = 'hymn_bg'

export type Theme = 'light' | 'dark'
export type ThemePreference = 'light' | 'dark' | 'system'
export type BackgroundId = 'plain' | 'dots' | 'grid' | 'stripes' | 'wash'

export const BACKGROUNDS: { id: BackgroundId; label: string }[] = [
  { id: 'plain', label: 'Plain' },
  { id: 'dots', label: 'Dot grid' },
  { id: 'grid', label: 'Line grid' },
  { id: 'stripes', label: 'Diagonal stripes' },
  { id: 'wash', label: 'Color wash' },
]

export function getSystemTheme(): Theme {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return 'dark'
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function resolveTheme(preference: ThemePreference): Theme {
  return preference === 'system' ? getSystemTheme() : preference
}

export function getStoredThemePreference(): ThemePreference {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    if (stored === 'light' || stored === 'dark' || stored === 'system') {
      return stored
    }
    return 'dark'
  } catch {
    return 'dark'
  }
}

export function getStoredTheme(): Theme {
  return resolveTheme(getStoredThemePreference())
}

export function applyThemeClass(preference: ThemePreference): Theme {
  const resolved = resolveTheme(preference)
  document.documentElement.classList.toggle('dark', resolved === 'dark')
  return resolved
}

export function applyTheme(theme: ThemePreference) {
  applyThemeClass(theme)
  try {
    localStorage.setItem(STORAGE_KEY, theme)
  } catch {
    // storage unavailable — theme applies for this session only
  }
}

export function toggleTheme(): Theme {
  const next: Theme = getStoredTheme() === 'dark' ? 'light' : 'dark'
  applyTheme(next)
  return next
}

export function getStoredBackground(): BackgroundId {
  try {
    const value = localStorage.getItem(BACKGROUND_STORAGE_KEY) as BackgroundId | null
    return BACKGROUNDS.some((option) => option.id === value) ? (value as BackgroundId) : 'plain'
  } catch {
    return 'plain'
  }
}

export function applyBackground(background: BackgroundId) {
  document.documentElement.dataset.bg = background
  try {
    localStorage.setItem(BACKGROUND_STORAGE_KEY, background)
  } catch {
    // storage unavailable — background applies for this session only
  }
}
