import type { LucideIcon } from 'lucide-react'
import { PackageOpenIcon } from 'lucide-react'
import type { ReactNode } from 'react'

interface MusicEmptyStateProps {
  icon?: LucideIcon
  title: string
  description?: string
  action?: ReactNode
}

/**
 * Dashed empty state for the music panels.
 *
 * NOTE: HeroUI v3's EmptyState in the installed version is a bare root with
 * no Indicator/Title/Description sub-components, so this custom state stays.
 */
export function MusicEmptyState({
  icon: Icon = PackageOpenIcon,
  title,
  description,
  action,
}: MusicEmptyStateProps) {
  return (
    <div
      role="status"
      className="flex flex-col items-center gap-2 rounded-[3px] border border-dashed border-separator bg-secondary/40 px-4 py-6 text-center"
    >
      <span
        aria-hidden="true"
        className="mb-1 flex size-10 items-center justify-center rounded-[3px] bg-secondary text-muted-foreground"
      >
        <Icon className="size-5" />
      </span>
      <p className="text-sm font-semibold text-foreground">{title}</p>
      {description && (
        <p className="max-w-xs text-xs text-muted-foreground">{description}</p>
      )}
      {action && <div className="mt-1">{action}</div>}
    </div>
  )
}
