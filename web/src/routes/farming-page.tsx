import { useMemo, useState } from 'react'
import { FishIcon, SparklesIcon } from 'lucide-react'

import {
  DEFAULT_FISHER_CONFIG,
  DEFAULT_OWO_CONFIG,
  useFarmingGuilds,
  useFisherStatus,
  useOwoStatus,
} from '@/api/farming'
import type { FisherConfig, OwoConfig } from '@/api/farming'
import { useSession } from '@/api/session'
import { PageHeader } from '@/components/commands/page-header'
import type { FarmingTab } from '@/components/farming/farming-helpers'
import { TabStatusDot } from '@/components/farming/farming-shared'
import { FisherTabSection } from '@/components/farming/fisher-tab'
import { OwoTabSection } from '@/components/farming/owo-tab'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { UnsavedChangesDialog } from '@/components/ui/unsaved-changes-dialog'
import { useDocumentHidden } from '@/hooks/use-document-hidden'
import { useUnsavedChanges } from '@/hooks/use-unsaved-changes'

export function FarmingPage() {
  const { data: session } = useSession()
  const activeAccount = session?.status === 'authenticated' ? session.data.activeAccount : null
  const accountScope = activeAccount === null ? 'none' : String(activeAccount)
  const hidden = useDocumentHidden()

  const [activeTab, setActiveTab] = useState<FarmingTab>('fisher')
  // Lift drafts into FarmingPage so switching Fisher/OwO tabs preserves unsaved edits.
  const [fisherDraft, setFisherDraft] = useState<{ scope: string; values: FisherConfig } | null>(
    null,
  )
  const [owoDraft, setOwoDraft] = useState<{ scope: string; values: OwoConfig } | null>(null)

  const guildsQuery = useFarmingGuilds(activeAccount)
  // Pause polling on the inactive tab while keeping status badge cached.
  const fisherStatusPeek = useFisherStatus(hidden || activeTab !== 'fisher', activeAccount)
  const owoStatusPeek = useOwoStatus(hidden || activeTab !== 'owo', activeAccount)

  const fisherServerConfig = fisherStatusPeek.data?.config ?? DEFAULT_FISHER_CONFIG
  const owoServerConfig = owoStatusPeek.data?.config ?? DEFAULT_OWO_CONFIG

  const fisherDirty = useMemo(
    () =>
      fisherDraft !== null &&
      fisherDraft.scope === accountScope &&
      JSON.stringify(fisherDraft.values) !== JSON.stringify(fisherServerConfig),
    [fisherDraft, accountScope, fisherServerConfig],
  )
  const owoDirty = useMemo(
    () =>
      owoDraft !== null &&
      owoDraft.scope === accountScope &&
      JSON.stringify(owoDraft.values) !== JSON.stringify(owoServerConfig),
    [owoDraft, accountScope, owoServerConfig],
  )

  const unsavedPrompt = useUnsavedChanges(fisherDirty || owoDirty)

  return (
    <div className="space-y-4">
      <PageHeader
        title="Farming"
        description="Virtual Fisher & OwO Bot automation with anti-24/7 scheduled breaks and manual/OCR CAPTCHA pause."
      />

      <Tabs
        value={activeTab}
        onValueChange={(next) => setActiveTab(next === 'owo' ? 'owo' : 'fisher')}
        className="space-y-4"
      >
        <TabsList className="w-full sm:w-auto">
          <TabsTrigger value="fisher" className="whitespace-nowrap px-2.5 py-2 sm:px-4">
            <FishIcon aria-hidden="true" className="size-4" />
            <span>Virtual Fisher</span>
            <TabStatusDot status={fisherStatusPeek.data?.runtime.status} />
          </TabsTrigger>
          <TabsTrigger value="owo" className="whitespace-nowrap px-2.5 py-2 sm:px-4">
            <SparklesIcon aria-hidden="true" className="size-4" />
            <span>OwO Bot</span>
            <TabStatusDot status={owoStatusPeek.data?.runtime.status} />
          </TabsTrigger>
        </TabsList>

        <TabsContent value="fisher">
          <FisherTabSection
            accountIndex={activeAccount}
            accountScope={accountScope}
            hidden={hidden || activeTab !== 'fisher'}
            guilds={guildsQuery.data ?? []}
            guildsLoading={guildsQuery.isFetching}
            onRefreshGuilds={() => void guildsQuery.refetch()}
            draft={fisherDraft}
            setDraft={setFisherDraft}
          />
        </TabsContent>

        <TabsContent value="owo">
          <OwoTabSection
            accountIndex={activeAccount}
            accountScope={accountScope}
            hidden={hidden || activeTab !== 'owo'}
            guilds={guildsQuery.data ?? []}
            guildsLoading={guildsQuery.isFetching}
            onRefreshGuilds={() => void guildsQuery.refetch()}
            draft={owoDraft}
            setDraft={setOwoDraft}
          />
        </TabsContent>
      </Tabs>

      <UnsavedChangesDialog prompt={unsavedPrompt} />
    </div>
  )
}
