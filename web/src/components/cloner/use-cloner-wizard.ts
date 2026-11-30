import { useEffect, useRef, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from '@heroui/react'

import {
  clonerStatusQueryKey,
  defaultClonerOptions,
  runClonerDryRun,
  startCloner,
  stopCloner,
  useClonerStatus,
  type ClonerGuildInfo,
  type ClonerOptions,
  type ClonerStats,
  type DryRunResult,
} from '@/api/cloner'
import { getErrorMessage } from '@/api/commands'
import { useSession } from '@/api/session'
import type { WizardStep } from '@/components/cloner/wizard-steps'

type PreviewResult = DryRunResult & { key: string }

/**
 * Wizard state machine for the server cloner. Owns every piece of step data
 * so navigating Back/Next never loses answers, plus the dry-run and
 * run/stop mutations wired to toasts and query invalidation.
 */
export function useClonerWizard() {
  const queryClient = useQueryClient()
  const { data: session } = useSession()
  const activeAccount = session?.status === 'authenticated' ? session.data.activeAccount : null

  const [step, setStep] = useState<WizardStep>(1)
  const [sourceId, setSourceId] = useState('')
  const [source, setSource] = useState<ClonerGuildInfo | null>(null)
  const [targetId, setTargetId] = useState('')
  const [target, setTarget] = useState<ClonerGuildInfo | null>(null)
  const [options, setOptions] = useState<ClonerOptions>(defaultClonerOptions)
  const [preview, setPreview] = useState<PreviewResult | null>(null)
  const [previewError, setPreviewError] = useState<string | null>(null)
  const [previewNonce, setPreviewNonce] = useState(0)
  const [armed, setArmed] = useState(false)
  const [finished, setFinished] = useState(false)
  const armedAtRef = useRef(0)
  const attemptedRef = useRef('')
  const autoJumpedRef = useRef(false)
  const wasRunningRef = useRef(false)

  // Fast 2 s heartbeat while a run was just armed (covers the gap until the
  // first status poll flips isRunning); the hook also watches isRunning.
  const statusQuery = useClonerStatus(armed && !finished, activeAccount)
  const isRunning = statusQuery.data?.isRunning ?? false

  // If the user visits or refreshes while a clone is already running, jump
  // straight to Step 4 to follow the live run.
  useEffect(() => {
    if (isRunning) {
      wasRunningRef.current = true
      if (!autoJumpedRef.current) {
        autoJumpedRef.current = true
        setStep(4)
        setFinished(false)
      }
    } else if (wasRunningRef.current) {
      wasRunningRef.current = false
      setFinished(true)
    }
  }, [isRunning])

  const previewKey =
    source && target ? `${source.id}|${target.id}|${JSON.stringify(options)}|${previewNonce}` : ''

  // Sequence-stamp each dry run so a slow response computed for previous
  // inputs (Back/Next then edit) can never be presented as the fresh preview.
  const requestSeqRef = useRef(0)

  const dryRun = useMutation({
    mutationFn: runClonerDryRun,
  })
  const { mutate: runDryRun, isPending: dryRunPending } = dryRun

  // Entering step 3 (or changing inputs) refreshes the impact preview.
  // `attempted` prevents retry loops after a failure; Retry bumps the nonce.
  useEffect(() => {
    if (step !== 3 || !source || !target || previewKey === '') return
    if (dryRunPending || attemptedRef.current === previewKey) return
    attemptedRef.current = previewKey
    const seq = ++requestSeqRef.current
    runDryRun(
      { sourceId: source.id, targetId: target.id, options },
      {
        onSuccess: (result) => {
          if (seq !== requestSeqRef.current) return
          setPreviewError(null)
          setPreview({ ...result, key: previewKey })
        },
        onError: (error) => {
          if (seq !== requestSeqRef.current) return
          setPreviewError(getErrorMessage(error, 'The dry run could not be calculated.'))
        },
      },
    )
  }, [step, source, target, previewKey, options, dryRunPending, runDryRun])

  const start = useMutation({
    mutationFn: startCloner,
    onSuccess: async () => {
      armedAtRef.current = Date.now()
      setArmed(true)
      setFinished(false)
      await queryClient.invalidateQueries({ queryKey: clonerStatusQueryKey(activeAccount) })
      toast.success('Clone started')
    },
    onError: (error) => toast.danger(getErrorMessage(error, 'Could not start the clone.')),
  })

  const stop = useMutation({
    mutationFn: stopCloner,
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: clonerStatusQueryKey(activeAccount) })
      toast.success('Stop signal sent')
    },
    onError: (error) => toast.danger(getErrorMessage(error, 'Could not stop the clone.')),
  })

  // Once a post-start poll reports idle again, mark the run as finished.
  useEffect(() => {
    if (!armed || start.isPending) return
    if (statusQuery.dataUpdatedAt > armedAtRef.current && statusQuery.data && !statusQuery.data.isRunning) {
      setFinished(true)
    }
  }, [armed, start.isPending, statusQuery.data, statusQuery.dataUpdatedAt])

  const resetWizard = () => {
    requestSeqRef.current += 1
    setStep(1)
    setSourceId('')
    setSource(null)
    setTargetId('')
    setTarget(null)
    setOptions(defaultClonerOptions())
    setPreview(null)
    setPreviewError(null)
    setArmed(false)
    setFinished(false)
    attemptedRef.current = ''
    autoJumpedRef.current = false
    wasRunningRef.current = false
  }

  const prevAccountRef = useRef(activeAccount)
  useEffect(() => {
    if (prevAccountRef.current !== activeAccount) {
      prevAccountRef.current = activeAccount
      requestSeqRef.current += 1
      setStep(1)
      setSourceId('')
      setSource(null)
      setTargetId('')
      setTarget(null)
      setOptions(defaultClonerOptions())
      setPreview(null)
      setPreviewError(null)
      setArmed(false)
      setFinished(false)
      attemptedRef.current = ''
      autoJumpedRef.current = false
      wasRunningRef.current = false
    }
  }, [activeAccount])

  const sameServer = source !== null && target !== null && source.id === target.id
  const validTarget = target !== null && target.isAdmin && source !== null && !sameServer

  const goBack = () => setStep((current) => Math.max(1, current - 1) as WizardStep)

  const goToStep = (targetStep: WizardStep) => {
    if (isRunning) return
    setStep((current) => (targetStep < current ? targetStep : current))
  }

  const viewLiveRun = () => setStep(4)

  const goNext = () => {
    if (step === 1 && !source) return
    if (step === 2 && !validTarget) return
    if (step === 3 && (!preview || preview.key !== previewKey)) return
    setStep((current) => Math.min(4, current + 1) as WizardStep)
  }

  const canAdvance =
    step < 4 &&
    ((step === 1 && source !== null) ||
      (step === 2 && validTarget) ||
      (step === 3 && preview !== null && preview.key === previewKey))

  const retryPreview = () => setPreviewNonce((nonce) => nonce + 1)

  return {
    step,
    sourceId,
    setSourceId,
    source,
    setSource,
    targetId,
    setTargetId,
    target,
    setTarget,
    sameServer,
    options,
    setOptions,
    preview,
    previewError,
    previewPending: dryRun.isPending,
    retryPreview,
    status: {
      isRunning,
      logs: statusQuery.data?.logs ?? [],
      stats: (statusQuery.data?.stats ?? null) as ClonerStats | null,
    },
    started: armed && !finished,
    finished,
    onStart: () =>
      start.mutate({ sourceId: source?.id ?? '', targetId: target?.id ?? '', options }),
    startPending: start.isPending,
    onStop: () => stop.mutate(),
    stopPending: stop.isPending,
    canAdvance,
    goBack,
    goToStep,
    viewLiveRun,
    goNext,
    resetWizard,
  }
}
