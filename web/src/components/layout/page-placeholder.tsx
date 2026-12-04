import type { ReactNode } from 'react'
import type { LucideIcon } from 'lucide-react'
import { PackageOpenIcon } from 'lucide-react'

import { PLACEHOLDER_DESCRIPTION } from './nav-config'

interface PagePlaceholderProps {
  title: string
  description?: string
  icon?: LucideIcon
  action?: ReactNode
}

/**
 * Shared empty state for pages that have not been migrated yet.
 * Keeps copy and layout consistent across all rebuilt sections.
 */
export function PagePlaceholder({
  title,
  description = PLACEHOLDER_DESCRIPTION,
  icon: Icon = PackageOpenIcon,
  action,
}: PagePlaceholderProps) {
  return (
    <section
      aria-labelledby="page-placeholder-title"
      className="mx-auto mt-6 flex w-full max-w-md flex-col items-center rounded-[4px] border border-border bg-card px-6 py-10 text-center shadow-[0_1px_2px_rgba(17,19,21,0.05)] sm:mt-10"
    >
      <div
        aria-hidden="true"
        className="mb-4 flex size-10 items-center justify-center rounded-[3px] border border-border bg-secondary text-foreground"
      >
        <Icon className="size-5" />
      </div>
      <h1
        id="page-placeholder-title"
        className="text-lg font-semibold tracking-tight text-foreground"
      >
        {title}
      </h1>
      <p className="mt-1.5 max-w-xs text-sm leading-relaxed text-muted-foreground">
        {description}
      </p>
      {action && <div className="mt-5">{action}</div>}
    </section>
  )
}
