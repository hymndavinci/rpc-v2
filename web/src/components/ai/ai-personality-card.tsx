import { useEffect, useRef, useState, type FormEvent } from 'react'
import { LoaderCircleIcon, RotateCcwIcon } from 'lucide-react'

import type { AiConfig, AiModelType } from '@/api/ai'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Textarea } from '@/components/ui/textarea'
import { UnsavedChangesDialog } from '@/components/ui/unsaved-changes-dialog'
import { useUnsavedChanges } from '@/hooks/use-unsaved-changes'

interface AiPersonalityCardProps {
  config: AiConfig
  saving: boolean
  onSave: (config: AiConfig) => void
}

const MODEL_OPTIONS: Array<{ value: AiModelType; label: string }> = [
  { value: 'slow', label: 'Slow (thinking) — best quality' },
  { value: 'fast', label: 'Fast (instruct) — high speed' },
]

interface PersonalityForm {
  modelType: AiModelType
  aiName: string
  backstory: string
  personality: string
  rules: string
}

/** Persona fields plus the slow/fast model profile, saved explicitly. */
export function AiPersonalityCard({ config, saving, onSave }: AiPersonalityCardProps) {
  const toForm = (source: AiConfig): PersonalityForm => ({
    modelType: source.modelType,
    aiName: source.aiName,
    backstory: source.backstory,
    personality: source.personality,
    rules: source.rules,
  })

  const [form, setForm] = useState(() => toForm(config))
  // Last server-side persona seen; lets the resync below apply only real
  // remote changes instead of clobbering in-progress edits on every refetch
  // (other cards save immediately, so config identity changes constantly).
  const serverSnapshotRef = useRef<PersonalityForm | null>(null)

  // Re-sync the form whenever fresh server data arrives.
  useEffect(() => {
    const incoming = toForm(config)
    setForm((prev) => {
      const seen = serverSnapshotRef.current
      serverSnapshotRef.current = incoming
      if (seen === null) return incoming
      const next = { ...prev }
      if (incoming.modelType !== seen.modelType) next.modelType = incoming.modelType
      if (incoming.aiName !== seen.aiName) next.aiName = incoming.aiName
      if (incoming.backstory !== seen.backstory) next.backstory = incoming.backstory
      if (incoming.personality !== seen.personality) next.personality = incoming.personality
      if (incoming.rules !== seen.rules) next.rules = incoming.rules
      return next
    })
  }, [config])

  const update = (patch: Partial<PersonalityForm>) => setForm((prev) => ({ ...prev, ...patch }))

  // Dirty against the current server-side persona. The config prop carries
  // the server values (other cards only change non-persona fields), so a
  // value comparison is enough — no ref read during render.
  const serverForm = toForm(config)
  const isDirty =
    form.modelType !== serverForm.modelType ||
    form.aiName !== serverForm.aiName ||
    form.backstory !== serverForm.backstory ||
    form.personality !== serverForm.personality ||
    form.rules !== serverForm.rules

  const unsavedPrompt = useUnsavedChanges(isDirty)

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!isDirty) return
    onSave({ ...config, ...form })
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Personality &amp; model</CardTitle>
        <CardDescription>Name, persona and response style for chat replies.</CardDescription>
        {isDirty && (
          <CardAction>
            <Badge variant="outline" className="border-warning/60 bg-warning/10 text-warning">
              Unsaved
            </Badge>
          </CardAction>
        )}
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} noValidate className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="ai-model-type" className="text-[13px]">Model profile</Label>
            <Select
              value={form.modelType}
              onValueChange={(value) => update({ modelType: value === 'fast' ? 'fast' : 'slow' })}
            >
              <SelectTrigger id="ai-model-type" className="w-full" aria-label="Model profile">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {MODEL_OPTIONS.map((option) => (
                  <SelectItem key={option.value} value={option.value}>
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="ai-name" className="text-[13px]">AI name</Label>
            <Input
              id="ai-name"
              value={form.aiName}
              placeholder="e.g. Hymn"
              autoComplete="off"
              disabled={saving}
              onChange={(event) => update({ aiName: event.target.value })}
            />
          </div>

          <div className="flex items-center gap-3 sm:col-span-2">
            <span className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
              Persona
            </span>
            <Separator className="flex-1" />
          </div>

          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="ai-backstory" className="text-[13px]">Backstory</Label>
            <Input
              id="ai-backstory"
              value={form.backstory}
              placeholder="You are a helpful assistant…"
              autoComplete="off"
              disabled={saving}
              onChange={(event) => update({ backstory: event.target.value })}
            />
          </div>

          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="ai-personality" className="text-[13px]">Personality</Label>
            <Input
              id="ai-personality"
              value={form.personality}
              placeholder="Funny, sarcastic, professional…"
              autoComplete="off"
              disabled={saving}
              onChange={(event) => update({ personality: event.target.value })}
            />
          </div>

          <div className="space-y-2 sm:col-span-2">
            <Label htmlFor="ai-rules" className="text-[13px]">System rules</Label>
            <Textarea
              id="ai-rules"
              rows={3}
              value={form.rules}
              placeholder="Keep answers short. Never ping @everyone."
              disabled={saving}
              onChange={(event) => update({ rules: event.target.value })}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-separator pt-4 sm:col-span-2">
            <p className="text-xs text-muted-foreground">
              Persona changes save only when you press Save.
            </p>
            <div className="flex items-center gap-2">
              {isDirty && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={saving}
                  onClick={() => setForm(toForm(config))}
                >
                  <RotateCcwIcon aria-hidden="true" />
                  Discard
                </Button>
              )}
              <Button type="submit" size="sm" disabled={saving || !isDirty}>
                {saving && <LoaderCircleIcon aria-hidden="true" className="animate-spin" />}
                Save settings
              </Button>
            </div>
          </div>
        </form>
      </CardContent>
      <UnsavedChangesDialog prompt={unsavedPrompt} />
    </Card>
  )
}
