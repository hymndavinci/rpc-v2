import { CheckIcon } from 'lucide-react'

import { cn } from '@/lib/utils'

const WIZARD_STEPS = ['Source', 'Target & options', 'Preview', 'Run'] as const

export type WizardStep = 1 | 2 | 3 | 4

interface WizardStepsProps {
  current: WizardStep
  onStepSelect?: (step: WizardStep) => void
  disabled?: boolean
}

/**
 * Numbered stepper with connectors between steps. Completed steps get a
 * success-tinted check (and can be clicked to jump back when not actively
 * cloning), the current step is highlighted, upcoming steps stay dashed and
 * muted.
 */
export function WizardSteps({ current, onStepSelect, disabled = false }: WizardStepsProps) {
  return (
    <ol
      className="flex flex-wrap items-center gap-y-2 text-sm"
      aria-label="Clone wizard steps"
    >
      {WIZARD_STEPS.map((title, index) => {
        const step = (index + 1) as WizardStep
        const isDone = step < current
        const isCurrent = step === current
        const isLast = index === WIZARD_STEPS.length - 1
        const canJump = isDone && !disabled && Boolean(onStepSelect)

        const badge = (
          <span
            aria-hidden="true"
            className={cn(
              'flex size-5 items-center justify-center rounded-full text-xs font-semibold',
              isCurrent && 'bg-primary text-primary-foreground',
              isDone && 'bg-success/15 text-success',
              !isCurrent && !isDone && 'bg-default',
            )}
          >
            {isDone ? <CheckIcon className="size-3" /> : index + 1}
          </span>
        )

        const pillClasses = cn(
          'flex items-center gap-2 rounded-md border px-3 py-1 transition-colors',
          isCurrent && 'border-primary/40 bg-primary/10 font-medium',
          isDone && 'border-success/40 bg-success/10 text-muted-foreground',
          canJump &&
            'cursor-pointer hover:border-success/70 hover:bg-success/15 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
          !isCurrent && !isDone && 'border-dashed text-muted-foreground',
        )

        return (
          <li key={title} className="flex items-center">
            {canJump ? (
              <button
                type="button"
                className={pillClasses}
                aria-label={`Go back to step ${step}: ${title}`}
                onClick={() => onStepSelect?.(step)}
              >
                {badge}
                {title}
              </button>
            ) : (
              <span
                aria-current={isCurrent ? 'step' : undefined}
                className={pillClasses}
              >
                {badge}
                {title}
              </span>
            )}
            {!isLast && (
              <span
                aria-hidden="true"
                className={cn(
                  'mx-2 h-px w-3 sm:w-6',
                  isDone ? 'bg-success/60' : 'bg-separator',
                )}
              />
            )}
          </li>
        )
      })}
    </ol>
  )
}
