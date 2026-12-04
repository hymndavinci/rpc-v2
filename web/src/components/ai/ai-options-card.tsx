import { useState, type FormEvent } from 'react'
import { PlusIcon, TriangleAlertIcon, XIcon } from 'lucide-react'

import type { AiConfig } from '@/api/ai'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'

interface AiOptionsCardProps {
  config: AiConfig
  saving: boolean
  onChange: (config: AiConfig) => void
}

/** Behavior toggles and the banned-words list; every change saves immediately. */
export function AiOptionsCard({ config, saving, onChange }: AiOptionsCardProps) {
  const [word, setWord] = useState('')
  const [confirmGlobalOpen, setConfirmGlobalOpen] = useState(false)

  const addWord = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const next = word.trim().toLowerCase()
    if (next === '' || config.bannedWords.includes(next)) return
    onChange({ ...config, bannedWords: [...config.bannedWords, next] })
    setWord('')
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Safety &amp; behavior</CardTitle>
        <CardDescription>Toggles applied everywhere the assistant is active.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex items-center justify-between gap-4 rounded-[3px] border border-destructive/40 bg-destructive/10 p-3">
          <div className="min-w-0">
            <Label htmlFor="ai-global" className="flex flex-col gap-1 text-[13px] text-destructive">
              <span>Global mode</span>
              <span className="text-xs font-normal text-muted-foreground">
                Reply everywhere, ignoring whitelists. High spam risk.
              </span>
            </Label>
          </div>
          <Switch
            id="ai-global"
            checked={config.global}
            disabled={saving}
            onCheckedChange={(checked) => {
              // Enabling is high-risk (replies everywhere); confirm first.
              // Disabling is always safe and applies immediately.
              if (checked) setConfirmGlobalOpen(true)
              else onChange({ ...config, global: false })
            }}
            aria-label="Enable global AI mode"
          />
        </div>

        <AlertDialog open={confirmGlobalOpen} onOpenChange={setConfirmGlobalOpen}>
          <AlertDialogContent size="sm">
            <AlertDialogHeader>
              <AlertDialogMedia>
                <TriangleAlertIcon aria-hidden="true" />
              </AlertDialogMedia>
              <AlertDialogTitle>Enable global mode?</AlertDialogTitle>
              <AlertDialogDescription>
                The assistant will reply in every server and channel, ignoring
                whitelists. This is a high spam risk and can get the account
                flagged.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                variant="destructive"
                onClick={() => onChange({ ...config, global: true })}
              >
                Enable everywhere
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        <div className="flex items-center justify-between gap-4">
          <Label htmlFor="ai-disable-ping" className="flex flex-col gap-1 text-[13px]">
            <span>Soft replies</span>
            <span className="text-xs font-normal text-muted-foreground">
              Answer without pinging the author.
            </span>
          </Label>
          <Switch
            id="ai-disable-ping"
            checked={config.disablePing}
            disabled={saving}
            onCheckedChange={(checked) => onChange({ ...config, disablePing: checked })}
            aria-label="Reply without pinging"
          />
        </div>

        <Separator />

        <div className="space-y-2">
          <Label htmlFor="ai-banned-word" className="text-[13px]">Banned words</Label>
          <form onSubmit={addWord} noValidate className="flex gap-2">
            <Input
              id="ai-banned-word"
              value={word}
              placeholder="e.g. age"
              autoComplete="off"
              className="flex-1"
              disabled={saving}
              onChange={(event) => setWord(event.target.value)}
            />
            <Button type="submit" size="sm" disabled={saving || word.trim() === ''}>
              <PlusIcon aria-hidden="true" />
              Add
            </Button>
          </form>
          {config.bannedWords.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Messages containing these words are ignored.
            </p>
          ) : (
            <ul role="list" aria-label="Banned words" className="flex flex-wrap gap-2">
              {config.bannedWords.map((banned) => (
                <li
                  key={banned}
                  className="flex items-center gap-1 rounded-[3px] border border-separator bg-secondary px-2 py-0.5 font-mono text-xs font-medium"
                >
                  {banned}
                  <button
                    type="button"
                    aria-label={`Remove banned word ${banned}`}
                    className="rounded-[3px] p-0.5 text-muted-foreground transition-colors hover:bg-destructive hover:text-danger-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                    disabled={saving}
                    onClick={() =>
                      onChange({
                        ...config,
                        bannedWords: config.bannedWords.filter((item) => item !== banned),
                      })
                    }
                  >
                    <XIcon aria-hidden="true" className="size-3" />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
