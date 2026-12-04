import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { PencilIcon, PlusIcon, SearchIcon } from 'lucide-react'
import { Table, toast } from '@heroui/react'

import {
  CLIPBOARD_QUERY_KEY,
  fetchClipboardEntries,
  removeClipboardEntry,
  type ClipboardEntry,
} from '@/api/commands'
import { getErrorMessage } from '@/lib/errors'
import { PageHeader } from '@/components/commands/page-header'
import { ListStates } from '@/components/commands/list-states'
import { ConfirmDeleteButton } from '@/components/commands/confirm-delete-button'
import { ClipboardEntryDialog } from '@/components/commands/clipboard-entry-dialog'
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

/**
 * Trigger → response manager. Data lives in a single `{triggers: {}}` map;
 * add and remove both go through POST `/api/clipboard` with an action field.
 */
export function ClipboardPage() {
  const queryClient = useQueryClient()
  const query = useQuery({ queryKey: CLIPBOARD_QUERY_KEY, queryFn: fetchClipboardEntries })

  const [search, setSearch] = useState('')
  const [dialogOpen, setDialogOpen] = useState(false)
  const [editing, setEditing] = useState<ClipboardEntry | null>(null)

  const entries: ClipboardEntry[] = useMemo(() => {
    const list = query.data ?? []
    return [...list].sort((a, b) => a.trigger.localeCompare(b.trigger))
  }, [query.data])

  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase()
    if (needle === '') return entries
    return entries.filter(
      (entry) =>
        entry.trigger.toLowerCase().includes(needle) ||
        entry.response.toLowerCase().includes(needle),
    )
  }, [entries, search])

  const invalidate = () => queryClient.invalidateQueries({ queryKey: CLIPBOARD_QUERY_KEY })

  const removeMutation = useMutation({
    mutationFn: removeClipboardEntry,
    onSuccess: async () => {
      await invalidate()
      toast.success('Mapping deleted')
    },
    onError: (error) => toast.danger(getErrorMessage(error, 'Could not delete the mapping.')),
  })

  const openAdd = () => {
    setEditing(null)
    setDialogOpen(true)
  }

  const openEdit = (entry: ClipboardEntry) => {
    setEditing(entry)
    setDialogOpen(true)
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Clipboard"
        description="Map message triggers to canned responses."
        actions={
          <Button size="sm" onClick={openAdd} disabled={query.isError}>
            <PlusIcon aria-hidden="true" />
            Add mapping
          </Button>
        }
      />

      <Card>
        <CardHeader>
          <CardTitle>Mappings</CardTitle>
          <CardDescription>
            {entries.length > 0
              ? `${entries.length} mapping${entries.length === 1 ? '' : 's'} saved.`
              : 'No mappings saved yet.'}
          </CardDescription>
          <CardAction className="w-full max-w-xs sm:w-64 max-sm:col-span-2 max-sm:row-start-3 max-sm:max-w-none">
            <div className="relative">
              <SearchIcon
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                type="search"
                value={search}
                placeholder="Filter mappings…"
                aria-label="Search clipboard mappings"
                className="pl-8"
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
          </CardAction>
        </CardHeader>
        <CardContent>
          <ListStates
            isLoading={query.isPending}
            error={query.isError ? query.error : undefined}
            onRetry={() => void query.refetch()}
            isEmpty={filtered.length === 0}
            emptyTitle={search.trim() === '' ? 'No mappings yet' : 'No matches'}
            emptyDescription={
              search.trim() === ''
                ? 'Add a trigger above so the bot can answer automatically.'
                : `Nothing matches “${search.trim()}”. Try a different filter.`
            }
            skeletonRows={3}
          >
            <Table>
              <Table.ScrollContainer>
                <Table.Content aria-label="Clipboard mappings" selectionMode="none">
                  <Table.Header>
                    <Table.Column isRowHeader>Trigger</Table.Column>
                    <Table.Column>Response</Table.Column>
                    <Table.Column className="w-20">
                      <span className="sr-only">Actions</span>
                    </Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {filtered.map((entry) => (
                      <Table.Row key={entry.trigger} id={entry.trigger}>
                        <Table.Cell className="max-w-48 truncate font-mono font-bold">{entry.trigger}</Table.Cell>
                        <Table.Cell className="max-w-md truncate text-muted-foreground">
                          {entry.response}
                        </Table.Cell>
                        <Table.Cell>
                          <span className="flex items-center justify-end gap-0.5">
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              aria-label={`Edit ${entry.trigger}`}
                              onClick={() => openEdit(entry)}
                            >
                              <PencilIcon aria-hidden="true" />
                            </Button>
                            <ConfirmDeleteButton
                              itemLabel={`"${entry.trigger}"`}
                              description="The bot will no longer reply to this trigger."
                              pending={removeMutation.isPending}
                              onConfirm={() => removeMutation.mutate(entry.trigger)}
                            />
                          </span>
                        </Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </Table.Content>
              </Table.ScrollContainer>
            </Table>
            {search.trim() !== '' && filtered.length > 0 && (
              <p className="mt-2 text-xs text-muted-foreground" role="status">
                Showing {filtered.length} of {entries.length} mappings.
              </p>
            )}
          </ListStates>
        </CardContent>
      </Card>

      <ClipboardEntryDialog open={dialogOpen} onOpenChange={setDialogOpen} initial={editing} />
    </div>
  )
}
