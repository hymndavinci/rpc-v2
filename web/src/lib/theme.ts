const STORAGE_KEY = 'bjc_theme'
const LEGACY_STORAGE_KEY = 'hymn_theme'

export type Theme = 'light' | 'dark'
export type ThemePreference = 'light' | 'dark' | 'system'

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
    localStorage.removeItem('bjc_bg')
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
