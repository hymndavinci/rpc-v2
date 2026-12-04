import { CheckIcon } from 'lucide-react'

import { cn } from '@/lib/utils'

const WIZARD_STEPS = [
  { num: '1', label: 'Source' },
  { num: '2', label: 'Target & options' },
  { num: '3', label: 'Preview' },
  { num: '4', label: 'Execute' },
] as const

export type WizardStep = 1 | 2 | 3 | 4

interface WizardStepsProps {
  current: WizardStep
  onStepSelect?: (step: WizardStep) => void
  disabled?: boolean
}

/**
 * Numbered stepper with connectors between steps. Completed steps get a
 * check badge (and can be clicked to jump back when not actively cloning),
 * the current step gets the primary highlight, and upcoming steps stay muted.
 */
export function WizardSteps({ current, onStepSelect, disabled = false }: WizardStepsProps) {
  return (
    <ol
      className="flex flex-wrap items-center gap-y-2 text-xs"
      aria-label="Clone wizard steps"
    >
      {WIZARD_STEPS.map(({ num, label }, index) => {
        const step = (index + 1) as WizardStep
        const isDone = step < current
        const isCurrent = step === current
        const isLast = index === WIZARD_STEPS.length - 1
        const canJump = isDone && !disabled && Boolean(onStepSelect)

        const badge = (
          <span
            aria-hidden="true"
            className={cn(
              'flex size-5 items-center justify-center rounded-[3px] font-mono text-xs font-semibold tabular-nums',
              isCurrent && 'bg-primary-foreground text-primary',
              isDone && 'bg-success text-success-foreground',
              !isCurrent && !isDone && 'bg-secondary text-muted-foreground',
            )}
          >
            {isDone ? <CheckIcon className="size-3" /> : num}
          </span>
        )

        const pillClasses = cn(
          'flex items-center gap-2 rounded-[3px] border px-3 py-1.5 text-xs font-medium transition-colors',
          isCurrent && 'border-border bg-primary font-semibold text-primary-foreground',
          isDone && 'border-separator bg-secondary text-foreground',
          canJump &&
            'cursor-pointer hover:bg-card focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
          !isCurrent && !isDone && 'border-dashed border-separator bg-card/60 text-muted-foreground',
        )

        return (
          <li key={label} className="flex items-center">
            {canJump ? (
              <button
                type="button"
                className={pillClasses}
                aria-label={`Go back to step ${step}: ${label}`}
                onClick={() => onStepSelect?.(step)}
              >
                {badge}
                <span>{label}</span>
              </button>
            ) : (
              <span
                aria-current={isCurrent ? 'step' : undefined}
                className={pillClasses}
              >
                {badge}
                <span>{label}</span>
              </span>
            )}
            {!isLast && (
              <span
                aria-hidden="true"
                className={cn(
                  'mx-1.5 h-0.5 w-3 sm:w-5',
                  isDone ? 'bg-border' : 'bg-border/30',
                )}
              />
            )}
          </li>
        )
      })}
    </ol>
  )
}
