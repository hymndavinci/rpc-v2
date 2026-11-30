import { AlertCircleIcon, ArrowLeftIcon, ArrowRightIcon, LoaderCircleIcon } from 'lucide-react'

import { PageHeader } from '@/components/commands/page-header'
import { ErrorState } from '@/components/commands/list-states'
import { ClonerOptionsList } from '@/components/cloner/cloner-options-list'
import { ClonerRunPanel } from '@/components/cloner/cloner-run-panel'
import { DryRunPreview } from '@/components/cloner/dry-run-preview'
import { GuildIdField } from '@/components/cloner/guild-id-field'
import { useClonerWizard } from '@/components/cloner/use-cloner-wizard'
import { WizardSteps } from '@/components/cloner/wizard-steps'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'

function WizardNav({
  onBack,
  onNext,
  nextLabel,
  nextDisabled,
  backDisabled = false,
}: {
  onBack: () => void
  onNext: () => void
  nextLabel: string
  nextDisabled: boolean
  backDisabled?: boolean
}) {
  return (
    <CardFooter className="flex items-center justify-between gap-3">
      <Button variant="outline" size="sm" onClick={onBack} disabled={backDisabled}>
        <ArrowLeftIcon aria-hidden="true" />
        Back
      </Button>
      <Button size="sm" onClick={onNext} disabled={nextDisabled}>
        {nextLabel}
        <ArrowRightIcon aria-hidden="true" />
      </Button>
    </CardFooter>
  )
}

/**
 * Server Cloner wizard: source -> target/options -> dry-run preview -> run.
 * Steps are guarded — Continue stays disabled until the current step
 * produced validated data, and Back keeps every previous answer.
 */
export function ServerClonerPage() {
  const wizard = useClonerWizard()

  return (
    <div className="space-y-4">
      <PageHeader
        title="Server Cloner"
        description="Copy roles, channels, emojis and server info from one server to another."
      />

      {wizard.status.isRunning && wizard.step !== 4 && (
        <Alert>
          <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <AlertTitle>Clone in progress</AlertTitle>
              <AlertDescription>
                A server clone is currently running for this account.
              </AlertDescription>
            </div>
            <Button type="button" size="sm" onClick={wizard.viewLiveRun}>
              View live run
              <ArrowRightIcon aria-hidden="true" />
            </Button>
          </div>
        </Alert>
      )}

      <WizardSteps
        current={wizard.step}
        onStepSelect={wizard.goToStep}
        disabled={wizard.status.isRunning}
      />

      {wizard.step === 1 && (
        <Card>
          <CardHeader>
            <CardTitle>Step 1 — Source server</CardTitle>
            <CardDescription>Choose the server whose structure will be copied.</CardDescription>
          </CardHeader>
          <CardContent className="max-w-xl space-y-4">
            <GuildIdField
              role="source"
              label="Source server ID"
              hint="The server whose structure will be copied."
              value={wizard.sourceId}
              onValueChange={wizard.setSourceId}
              onResolved={wizard.setSource}
            />
            <p className="text-xs text-muted-foreground">
              The account must be a member of the source server.
            </p>
          </CardContent>
          <WizardNav
            onBack={wizard.goBack}
            onNext={wizard.goNext}
            nextLabel="Continue"
            nextDisabled={!wizard.canAdvance}
            backDisabled={wizard.step === 1}
          />
        </Card>
      )}

      {wizard.step === 2 && (
        <Card>
          <CardHeader>
            <CardTitle>Step 2 — Target &amp; options</CardTitle>
            <CardDescription>Choose the destination server and what to clone.</CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="max-w-xl">
              <GuildIdField
                role="target"
                label="Target server ID"
                hint="The server that will be modified."
                value={wizard.targetId}
                onValueChange={wizard.setTargetId}
                onResolved={wizard.setTarget}
              />
            </div>
            {wizard.sameServer && (
              <Alert variant="destructive">
                <AlertCircleIcon aria-hidden="true" />
                <AlertTitle>Invalid target server</AlertTitle>
                <AlertDescription>
                  Source and target server cannot be the same. Pick a different destination server.
                </AlertDescription>
              </Alert>
            )}
            {wizard.target && !wizard.target.isAdmin && (
              <Alert variant="destructive">
                <AlertTitle>Administrator required</AlertTitle>
                <AlertDescription>
                  The bot needs Administrator permission on the target server before cloning can
                  run.
                </AlertDescription>
              </Alert>
            )}
            <ClonerOptionsList options={wizard.options} onChange={wizard.setOptions} />
          </CardContent>
          <WizardNav
            onBack={wizard.goBack}
            onNext={wizard.goNext}
            nextLabel="Continue"
            nextDisabled={!wizard.canAdvance}
          />
        </Card>
      )}

      {wizard.step === 3 && (
        <Card>
          <CardHeader>
            <CardTitle>Step 3 — Preview impact</CardTitle>
            <CardDescription>Review what will be deleted and cloned before running.</CardDescription>
          </CardHeader>
          <CardContent>
            {wizard.previewPending ? (
              <p
                className="flex items-center gap-2 text-sm text-muted-foreground"
                aria-live="polite"
              >
                <LoaderCircleIcon aria-hidden="true" className="size-4 animate-spin" />
                Calculating impact…
              </p>
            ) : wizard.previewError ? (
              <ErrorState error={new Error(wizard.previewError)} onRetry={wizard.retryPreview} />
            ) : wizard.preview ? (
              <DryRunPreview result={wizard.preview} options={wizard.options} />
            ) : (
              <p className="text-sm text-muted-foreground">Preparing preview…</p>
            )}
          </CardContent>
          <WizardNav
            onBack={wizard.goBack}
            onNext={wizard.goNext}
            nextLabel="Go to run"
            nextDisabled={!wizard.canAdvance}
          />
        </Card>
      )}

      {wizard.step === 4 && (
        <ClonerRunPanel
          status={wizard.status}
          started={wizard.started}
          finished={wizard.finished}
          preview={wizard.preview}
          options={wizard.options}
          targetName={wizard.target?.name ?? wizard.preview?.target.name}
          onBackToPreview={wizard.preview ? wizard.goBack : undefined}
          onStart={wizard.onStart}
          startPending={wizard.startPending}
          onStop={wizard.onStop}
          stopPending={wizard.stopPending}
          onNewClone={wizard.resetWizard}
        />
      )}
    </div>
  )
}
