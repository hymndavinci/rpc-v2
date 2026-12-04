import { useEffect, useId, useRef, useState, type ClipboardEvent } from 'react'
import { useMutation } from '@tanstack/react-query'
import { CheckCircle2Icon, LoaderCircleIcon, XCircleIcon } from 'lucide-react'

import {
  validateEntity,
  validateMirrorChannel,
  type EntityMatch,
} from '@/api/commands'
import { friendlyErrorMessage } from '@/lib/errors'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

const SNOWFLAKE_PATTERN = /^\d{15,22}$/
const MENTION_WRAPPER_PATTERN = /^<(?:#|@!?|@&)(\d+)>$/
const VALIDATION_DEBOUNCE_MS = 400

function stripMentionWrapper(raw: string): string {
  const trimmed = raw.trim()
  const match = MENTION_WRAPPER_PATTERN.exec(trimmed)
  return match?.[1] ?? raw
}

type ValidationState =
  | { status: 'idle' }
  | { status: 'format-error'; message: string }
  | { status: 'checking' }
  | { status: 'valid'; match: EntityMatch }
  | { status: 'invalid'; message: string }

interface EntityFieldProps {
  /** Backend validator to hit: `/api/validate/{kind}` or the mirror one. */
  kind: 'guild' | 'channel' | 'user' | 'mixed' | 'mirror'
  label: string
  placeholder?: string
  hint?: string
  /** Mirror only: which side of the pair this input describes. */
  mirrorRole?: 'source' | 'target'
  /** Mirror only: also require MANAGE_WEBHOOKS on the target. */
  checkWebhook?: boolean
  disabled?: boolean
  /** Optional pre-populated ID (e.g. edit mode); automatically validated. */
  initialValue?: string
  /** Bump to programmatically clear the field (after a successful add). */
  clearSignal?: number
  onResolved?: (match: EntityMatch | null) => void
}

/**
 * Snowflake input with mention-wrapper stripping, inline format validation,
 * and debounced (400 ms) server-side validation.
 * Reports the resolved entity back to the parent so submit buttons can
 * stay disabled until the ID is confirmed.
 */
export function EntityField({
  kind,
  label,
  placeholder,
  hint,
  mirrorRole = 'source',
  checkWebhook = false,
  disabled = false,
  initialValue,
  clearSignal = 0,
  onResolved,
}: EntityFieldProps) {
  const inputId = useId()
  const [value, setValue] = useState(() => stripMentionWrapper(initialValue ?? ''))
  const [asyncResult, setAsyncResult] = useState<
    | { key: string; status: 'valid'; match: EntityMatch }
    | { key: string; status: 'invalid'; message: string }
    | null
  >(null)

  const [prevInitial, setPrevInitial] = useState(initialValue)
  if (initialValue !== prevInitial) {
    setPrevInitial(initialValue)
    if (initialValue !== undefined) {
      setValue(stripMentionWrapper(initialValue))
      setAsyncResult(null)
    }
  }

  const [prevClearSignal, setPrevClearSignal] = useState(clearSignal)
  if (clearSignal !== prevClearSignal) {
    setPrevClearSignal(clearSignal)
    setValue('')
    setAsyncResult(null)
  }

  const trimmedId = value.trim()
  const requestKey = `${kind}:${mirrorRole}:${checkWebhook ? '1' : '0'}:${trimmedId}`

  const resolvedRef = useRef(onResolved)
  useEffect(() => {
    resolvedRef.current = onResolved
  }, [onResolved])

  const latestKeyRef = useRef(requestKey)

  const { mutate: runValidation } = useMutation({
    mutationFn: ({ id }: { id: string; key: string }) =>
      kind === 'mirror'
        ? validateMirrorChannel(id, mirrorRole, checkWebhook)
        : validateEntity(kind, id),
    onSuccess: (match, { key }) => {
      if (latestKeyRef.current !== key) return
      setAsyncResult({ key, status: 'valid', match })
      resolvedRef.current?.(match)
    },
    onError: (error, { key }) => {
      if (latestKeyRef.current !== key) return
      setAsyncResult({
        key,
        status: 'invalid',
        message: friendlyErrorMessage(error, 'Validation failed.'),
      })
      resolvedRef.current?.(null)
    },
  })

  useEffect(() => {
    latestKeyRef.current = requestKey
    if (trimmedId === '' || !SNOWFLAKE_PATTERN.test(trimmedId)) {
      resolvedRef.current?.(null)
      return
    }
    resolvedRef.current?.(null)
    const timer = setTimeout(
      () => runValidation({ id: trimmedId, key: requestKey }),
      VALIDATION_DEBOUNCE_MS,
    )
    return () => clearTimeout(timer)
  }, [trimmedId, requestKey, runValidation])

  const state: ValidationState =
    trimmedId === ''
      ? { status: 'idle' }
      : !SNOWFLAKE_PATTERN.test(trimmedId)
        ? {
            status: 'format-error',
            message: 'Enter a valid 15–22 digit Discord ID (or paste a mention).',
          }
        : asyncResult?.key === requestKey
          ? asyncResult.status === 'valid'
            ? { status: 'valid', match: asyncResult.match }
            : { status: 'invalid', message: asyncResult.message }
          : { status: 'checking' }

  const handlePaste = (event: ClipboardEvent<HTMLInputElement>) => {
    const pasted = event.clipboardData.getData('text')
    const match = MENTION_WRAPPER_PATTERN.exec(pasted.trim())
    if (match?.[1]) {
      event.preventDefault()
      setValue(match[1])
      setAsyncResult(null)
    }
  }

  return (
    <div className="min-w-0 flex-1">
      <Label htmlFor={inputId}>{label}</Label>
      <Input
        id={inputId}
        className="mt-1.5 font-mono text-sm"
        value={value}
        placeholder={placeholder}
        inputMode="numeric"
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        aria-invalid={state.status === 'format-error' || state.status === 'invalid'}
        onPaste={handlePaste}
        onChange={(event) => {
          setValue(stripMentionWrapper(event.target.value))
          setAsyncResult(null)
        }}
      />
      <div aria-live="polite" className="mt-1.5 flex min-h-5 flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        {state.status === 'idle' && hint && (
          <span className="text-muted-foreground">{hint}</span>
        )}
        {state.status === 'format-error' && (
          <span role="alert" className="text-destructive">
            {state.message}
          </span>
        )}
        {state.status === 'checking' && (
          <>
            <Badge variant="secondary">
              <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
              Checking…
            </Badge>
            <span className="text-muted-foreground">Looking up ID</span>
          </>
        )}
        {state.status === 'valid' && (
          <>
            <Badge variant="outline" className="bg-success text-success-foreground">
              <CheckCircle2Icon aria-hidden="true" />
              Valid
            </Badge>
            <span className="min-w-0 truncate font-medium">{state.match.label}</span>
            {state.match.detail && (
              <span className="min-w-0 truncate text-muted-foreground">{state.match.detail}</span>
            )}
          </>
        )}
        {state.status === 'invalid' && (
          <>
            <Badge variant="destructive">
              <XCircleIcon aria-hidden="true" />
              Invalid
            </Badge>
            <span className="min-w-0 truncate text-muted-foreground">{state.message}</span>
          </>
        )}
      </div>
    </div>
  )
}
