/** True when the value looks like a usable remote image URL (http or https). */
export function isHttpUrl(value: string | undefined | null): boolean {
  return typeof value === 'string' && /^https?:\/\//i.test(value)
}

/**
 * True when the URL points at a Pinterest PAGE (pinterest.com/pin/…, pin.it)
 * instead of the direct image CDN (i.pinimg.com). Page links render as HTML,
 * so they fail as <img> sources and as Discord assets.
 */
export function isPinterestPageUrl(value: string | undefined | null): boolean {
  if (!isHttpUrl(value)) return false
  try {
    const host = new URL(value as string).hostname.toLowerCase()
    return host === 'pin.it' || host.endsWith('pinterest.com')
  } catch {
    return false
  }
}

export const DIRECT_IMAGE_HINT =
  'Use the direct image link (right-click → Copy image address).'

export const EXTERNAL_URL_HINT =
  'External URLs are stored as-is; Discord may require an uploaded/app asset for some clients.'

export const IMAGE_FAILED_TITLE =
  'Image failed to load. Common causes: the URL is a webpage instead of a direct image (e.g. pinterest.com/pin/…) or the host blocks hotlinking.'
