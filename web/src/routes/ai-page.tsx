import { useEffect, useMemo, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from '@heroui/react'

import { aiConfigQueryKey, fetchAi, saveAi, type AiConfig, type AiData, type EnrichedServer } from '@/api/ai'
import { getErrorMessage } from '@/api/commands'
import { fetchGuilds, musicKeys } from '@/api/music'
import { useSession } from '@/api/session'
import { AiOptionsCard } from '@/components/ai/ai-options-card'
import { AiPersonalityCard } from '@/components/ai/ai-personality-card'
import { AiServersCard } from '@/components/ai/ai-servers-card'
import { ErrorState, TableSkeleton } from '@/components/commands/list-states'
import { PageHeader } from '@/components/commands/page-header'
import { Card, CardContent } from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useSerializedSave } from '@/hooks/use-serialized-save'

/**
 * AI chat configuration. Edits apply to a local draft and persist by POSTing
 * the whole config (the backend saves the request body verbatim).
 */
export function AiPage() {
  const queryClient = useQueryClient()
  const { data: session } = useSession()
  const activeAccount = session?.status === 'authenticated' ? session.data.activeAccount : null
  const activeAccountRef = useRef(activeAccount)
  useEffect(() => {
    activeAccountRef.current = activeAccount
  }, [activeAccount])

  const query = useQuery({ queryKey: aiConfigQueryKey(activeAccount), queryFn: fetchAi })
  const guilds = useQuery({ queryKey: musicKeys.guilds(activeAccount), queryFn: fetchGuilds })

  const [draft, setDraft] = useState<AiData | null>(null)

  const prevAccountRef = useRef(activeAccount)
  useEffect(() => {
    if (prevAccountRef.current !== activeAccount) {
      prevAccountRef.current = activeAccount
      setDraft(null)
    }
  }, [activeAccount])

  // Re-sync the draft whenever fresh server data arrives.
  useEffect(() => {
    if (query.data) setDraft(query.data)
  }, [query.data])

  // Serialized: rapid toggles queue instead of racing, and one toast covers
  // the whole batch.
  const saver = useSerializedSave({
    save: (data: Pick<AiData, 'config' | 'extra'>) => saveAi(data),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: aiConfigQueryKey(activeAccountRef.current) })
      toast.success('AI settings saved')
    },
    onError: (error) => {
      toast.danger(getErrorMessage(error, 'Could not save AI settings.'))
      void queryClient.invalidateQueries({ queryKey: aiConfigQueryKey(activeAccountRef.current) })
    },
  })

  const commit = (config: AiConfig) => {
    if (!draft) return
    const next = { ...draft, config }
    setDraft(next)
    saver.save({ config, extra: next.extra })
  }

  // All known servers (for switching) plus any enabled IDs missing from that list.
  const serverOptions = useMemo<EnrichedServer[]>(() => {
    if (!draft) return []
    const merged = new Map<string, EnrichedServer>()
    for (const guild of guilds.data ?? []) {
      merged.set(guild.id, { id: guild.id, name: guild.name, icon: guild.iconUrl ?? '' })
    }
    for (const server of draft.enrichedServers) {
      if (!merged.has(server.id)) merged.set(server.id, server)
    }
    return [...merged.values()].sort((a, b) => a.name.localeCompare(b.name))
  }, [draft, guilds.data])

  if (!draft) {
    if (query.isError) {
      return (
        <div className="space-y-4">
          <PageHeader
            title="AI Chat"
            description="Configure the assistant's persona, servers and safety rules."
          />
          <ErrorState error={query.error} onRetry={() => void query.refetch()} />
        </div>
      )
    }
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading AI settings">
        <PageHeader title="AI Chat" />
        {[0, 1].map((index) => (
          <Card key={index}>
            <CardContent className="space-y-3">
              <Skeleton className="h-5 w-36" />
              <Skeleton className="h-10 w-full" />
              <Skeleton className="h-10 w-full" />
            </CardContent>
          </Card>
        ))}
        <TableSkeleton rows={3} label="Loading AI configuration" />
      </div>
    )
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="AI Chat"
        description="Configure the assistant's persona, servers and safety rules."
      />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <AiPersonalityCard
            config={draft.config}
            saving={saver.isSaving}
            onSave={commit}
          />
        </div>
        <div className="flex flex-col gap-4 lg:col-span-5">
          <AiServersCard
            servers={serverOptions}
            enabledIds={draft.config.enabledServers}
            saving={saver.isSaving}
            guildsError={guilds.isError ? guilds.error : undefined}
            onRetryGuilds={() => void guilds.refetch()}
            onToggle={(id, enabled) => {
              const next = enabled
                ? [...new Set([...draft.config.enabledServers, id])]
                : draft.config.enabledServers.filter((item) => item !== id)
              commit({ ...draft.config, enabledServers: next })
            }}
          />
          <AiOptionsCard config={draft.config} saving={saver.isSaving} onChange={commit} />
        </div>
      </div>
    </div>
  )
}
