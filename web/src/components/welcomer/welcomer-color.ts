const HEX_COLOR_PATTERN = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/

/** Clamps arbitrary stored colors to a 6-digit `#rrggbb` value an `<input type="color">` accepts. */
export function normalizeHexColor(value: string | undefined, fallback = '#ffffff'): string {
  if (!value) return fallback
  const trimmed = value.trim()
  const withHash = trimmed.startsWith('#') ? trimmed : `#${trimmed}`
  if (!HEX_COLOR_PATTERN.test(withHash)) return fallback
  if (withHash.length === 4) {
    const [, r, g, b] = withHash
    return `#${r}${r}${g}${g}${b}${b}`.toLowerCase()
  }
  return withHash.toLowerCase()
}
