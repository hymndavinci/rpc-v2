const FALLBACK_TIME_ZONES = [
  'UTC',
  'Asia/Jakarta',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Asia/Kolkata',
  'Asia/Dubai',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'America/New_York',
  'America/Chicago',
  'America/Los_Angeles',
  'Australia/Sydney',
] as const

type SupportedValuesOf = (key: string) => string[]

/** All IANA zones via `Intl.supportedValuesOf` when available, else a short static list. */
export function getTimeZoneOptions(): string[] {
  const intl = Intl as unknown as { supportedValuesOf?: SupportedValuesOf }
  try {
    const zones = intl.supportedValuesOf?.('timeZone')
    // `supportedValuesOf('timeZone')` does not contain UTC, so a device set
    // to UTC would show an empty selection — prepend it explicitly.
    if (Array.isArray(zones) && zones.length > 0) {
      return ['UTC', ...zones.filter((zone) => zone !== 'UTC')]
    }
  } catch {
    // Older runtimes: use the fallback list below.
  }
  return [...FALLBACK_TIME_ZONES]
}

/** The device's IANA zone, falling back to UTC when it cannot be resolved. */
export function getLocalTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'
  } catch {
    return 'UTC'
  }
}

function getZoneOffsetMs(timeZone: string, date: Date): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(date)
  const values: Record<string, number> = {}
  for (const part of parts) {
    if (part.type !== 'literal') values[part.type] = Number(part.value)
  }
  const asUtc = Date.UTC(
    values.year ?? 1970,
    (values.month ?? 1) - 1,
    values.day ?? 1,
    (values.hour ?? 0) % 24,
    values.minute ?? 0,
    values.second ?? 0,
  )
  return asUtc - date.getTime()
}

/**
 * Converts a `datetime-local` wall-clock value plus an IANA zone into a UTC
 * ISO instant so the backend stores the exact moment the user picked.
 * Returns null for malformed input.
 */
export function zonedWallClockToIso(localDateTime: string, timeZone: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?$/.exec(localDateTime)
  if (!match || timeZone.trim() === '') return null
  const naiveUtc = Date.UTC(
    Number(match[1]),
    Number(match[2]) - 1,
    Number(match[3]),
    Number(match[4]),
    Number(match[5]),
    match[6] ? Number(match[6]) : 0,
  )
  let offset = getZoneOffsetMs(timeZone, new Date(naiveUtc))
  offset = getZoneOffsetMs(timeZone, new Date(naiveUtc - offset)) // settle DST edges
  return new Date(naiveUtc - offset).toISOString()
}
