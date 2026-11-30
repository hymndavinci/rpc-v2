import { useEffect, useRef } from 'react'

/** Distance from the bottom (px) within which the view still follows new lines. */
const NEAR_BOTTOM_PX = 96

/**
 * Follows new log lines without hijacking the page: scrolls only the nearest
 * scrollable ancestor (the log container), and only while the user is already
 * near the bottom — reading older lines is never interrupted. Attach the
 * returned ref to a sentinel element at the end of the log.
 */
export function useLogAutoScroll(lineCount: number) {
  const bottomRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const sentinel = bottomRef.current
    if (!sentinel) return
    let container: HTMLElement | null = sentinel.parentElement
    while (container && container.scrollHeight <= container.clientHeight + 1) {
      container = container.parentElement
    }
    if (!container) return
    const distanceFromBottom =
      container.scrollHeight - container.scrollTop - container.clientHeight
    if (distanceFromBottom <= NEAR_BOTTOM_PX) {
      container.scrollTop = container.scrollHeight
    }
  }, [lineCount])

  return bottomRef
}
