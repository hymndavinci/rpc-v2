import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { LoaderCircleIcon, SearchIcon } from 'lucide-react'
import { Table, toast } from '@heroui/react'

import {
  allowedUsersQueryKey,
  fetchAllowedUsers,
  mutateAllowedUsers,
  type EntityMatch,
  type AllowedUser,
} from '@/api/commands'
import { getErrorMessage } from '@/lib/errors'
import { useSession } from '@/api/session'
import { PageHeader } from '@/components/commands/page-header'
import { ListStates } from '@/components/commands/list-states'
import { EntityField } from '@/components/commands/entity-validator'
import { ConfirmDeleteButton } from '@/components/commands/confirm-delete-button'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'

function formatAddedAt(value?: string): string {
  if (!value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? '—' : date.toLocaleDateString()
}

/**
 * Whitelist of users commands respond to. GET /api/allowed returns enriched
 * users; POST takes `{ action: 'add' | 'remove', id }`.
 */
export function AllowedUsersPage() {
  const queryClient = useQueryClient()
  const { data: session } = useSession()
  const activeAccount = session?.status === 'authenticated' ? session.data.activeAccount : null
  const query = useQuery({
    queryKey: allowedUsersQueryKey(activeAccount),
    queryFn: fetchAllowedUsers,
  })

  const [match, setMatch] = useState<EntityMatch | null>(null)
  const [clearSignal, setClearSignal] = useState(0)
  const [search, setSearch] = useState('')

  const invalidate = (targetAccount: number | null = activeAccount) =>
    queryClient.invalidateQueries({ queryKey: allowedUsersQueryKey(targetAccount) })

  const addMutation = useMutation({
    mutationFn: (id: string) => mutateAllowedUsers('add', id),
    onMutate: () => ({ targetAccount: activeAccount }),
    onSuccess: async (_data, _vars, context) => {
      await invalidate(context?.targetAccount ?? activeAccount)
      toast.success('User added to the whitelist')
      setMatch(null)
      setClearSignal((current) => current + 1)
    },
    onError: (error) => toast.danger(getErrorMessage(error, 'Could not add the user.')),
  })

  const removeMutation = useMutation({
    mutationFn: (id: string) => mutateAllowedUsers('remove', id),
    onMutate: () => ({ targetAccount: activeAccount }),
    onSuccess: async (_data, _vars, context) => {
      await invalidate(context?.targetAccount ?? activeAccount)
      toast.success('User removed from the whitelist')
    },
    onError: (error) => toast.danger(getErrorMessage(error, 'Could not remove the user.')),
  })

  const users: AllowedUser[] = useMemo(() => query.data ?? [], [query.data])
  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (q === '') return users
    return users.filter(
      (user) => user.username.toLowerCase().includes(q) || user.id.includes(q),
    )
  }, [users, search])

  const busy = addMutation.isPending || removeMutation.isPending

  const handleAdd = () => {
    if (!match) return
    addMutation.mutate(match.id)
  }

  return (
    <div className="space-y-4">
      <PageHeader
        title="Allowed Users"
        description="Only whitelisted users can trigger commands on the active account."
      />

      <div className="grid grid-cols-1 items-start gap-3 xl:grid-cols-[minmax(0,380px)_minmax(0,1fr)]">
        <Card className="min-w-0 xl:sticky top-16">
          <CardHeader>
            <CardTitle>Add user</CardTitle>
            <CardDescription>
              The ID is verified against Discord before it is added.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <form
              noValidate
              className="flex items-start gap-2"
              onSubmit={(event) => {
                event.preventDefault()
                handleAdd()
              }}
            >
              <EntityField
                kind="user"
                label="User ID"
                placeholder="e.g. 123456789012345678"
                hint="Type a full Discord user ID."
                disabled={busy}
                clearSignal={clearSignal}
                onResolved={setMatch}
              />
              <Button type="submit" size="sm" className="mt-7 shrink-0" disabled={!match || busy}>
                {addMutation.isPending && <LoaderCircleIcon aria-hidden="true" className="animate-spin" />}
                Add
              </Button>
            </form>
          </CardContent>
        </Card>

        <Card className="min-w-0">
          <CardHeader>
            <CardTitle>Whitelist</CardTitle>
            <CardDescription>
              {users.length > 0
                ? `${users.length} user${users.length === 1 ? '' : 's'} allowed.`
                : 'No users whitelisted yet.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {users.length > 0 && (
              <div className="relative">
                <SearchIcon
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Filter by username or ID…"
                  aria-label="Filter allowed users"
                  className="pl-8 text-sm"
                />
              </div>
            )}

            <ListStates
              isLoading={query.isPending}
              error={query.isError ? query.error : undefined}
              onRetry={() => void query.refetch()}
              isEmpty={users.length === 0}
              emptyTitle="No users whitelisted"
              emptyDescription="Add a user to get started so their commands start being handled."
              skeletonRows={4}
            >
              {filteredUsers.length === 0 ? (
                <div className="flex flex-col items-center gap-2 rounded-[3px] border border-dashed border-separator bg-secondary/40 py-6 text-center text-xs text-muted-foreground">
                  <p>No allowed users match &ldquo;{search.trim()}&rdquo;.</p>
                  <Button type="button" variant="outline" size="xs" onClick={() => setSearch('')}>
                    Clear search
                  </Button>
                </div>
              ) : (
                <Table>
                  <Table.ScrollContainer>
                    <Table.Content aria-label="Whitelisted users" selectionMode="none">
                      <Table.Header>
                        <Table.Column isRowHeader>User</Table.Column>
                        <Table.Column className="hidden sm:table-cell">User ID</Table.Column>
                        <Table.Column>Added</Table.Column>
                        <Table.Column className="w-12">
                          <span className="sr-only">Actions</span>
                        </Table.Column>
                      </Table.Header>
                      <Table.Body>
                        {filteredUsers.map((user) => (
                          <Table.Row key={user.id} id={user.id}>
                            <Table.Cell>
                              <span className="flex items-center gap-2.5">
                                <Avatar className="size-7">
                                  {user.avatar && (
                                    <AvatarImage src={user.avatar} alt="" loading="lazy" />
                                  )}
                                  <AvatarFallback className="text-xs">
                                    {user.username.charAt(0).toUpperCase()}
                                  </AvatarFallback>
                                </Avatar>
                                <span className="font-medium">{user.username}</span>
                              </span>
                            </Table.Cell>
                            <Table.Cell className="hidden font-mono text-xs text-muted-foreground sm:table-cell">
                              {user.id}
                            </Table.Cell>
                            <Table.Cell className="text-muted-foreground">
                              {formatAddedAt(user.addedAt)}
                            </Table.Cell>
                            <Table.Cell className="text-right">
                              <ConfirmDeleteButton
                                itemLabel={user.username}
                                description="Commands from this user will be ignored."
                                pending={busy}
                                onConfirm={() => removeMutation.mutate(user.id)}
                              />
                            </Table.Cell>
                          </Table.Row>
                        ))}
                      </Table.Body>
                    </Table.Content>
                  </Table.ScrollContainer>
                </Table>
              )}
            </ListStates>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
