import { useId, useMemo, useRef, useState, type FormEvent } from 'react'
import { Table } from '@heroui/react'
import { CheckIcon, PencilIcon, PlusIcon, SearchIcon, XIcon } from 'lucide-react'

import type { EntityMatch } from '@/api/commands'
import { EntityField } from '@/components/commands/entity-validator'
import { ConfirmDeleteButton } from '@/components/commands/confirm-delete-button'
import { ListStates } from '@/components/commands/list-states'
import { Avatar, AvatarFallback } from '@/components/ui/avatar'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Separator } from '@/components/ui/separator'

interface ReactionTriggersCardProps {
  variant: 'text' | 'user'
  entries: Array<[string, string[]]>
  /** Resolved usernames for user triggers, keyed by user ID (session cache). */
  userNames: Record<string, string>
  saving: boolean
  onAdd: (key: string, emojis: string[], label?: string) => void
  onEdit?: (previousKey: string, nextKey: string, emojis: string[], label?: string) => void
  onRemove: (key: string) => void
}

function parseEmojis(value: string): string[] {
  return [...new Set(value.split(/[\s,]+/).map((part) => part.trim()).filter(Boolean))]
}

/** Add/edit form + searchable table for one trigger collection (text phrases or users). */
export function ReactionTriggersCard({
  variant,
  entries,
  userNames,
  saving,
  onAdd,
  onEdit,
  onRemove,
}: ReactionTriggersCardProps) {
  const isUser = variant === 'user'
  // Two instances of this card render on one page, so static ids would
  // collide — scope them per instance.
  const keyId = useId()
  const emojisId = useId()
  const emojisInputRef = useRef<HTMLInputElement>(null)
  const [key, setKey] = useState('')
  const [emojis, setEmojis] = useState('')
  const [userMatch, setUserMatch] = useState<EntityMatch | null>(null)
  const [fieldReset, setFieldReset] = useState(0)
  const [editingKey, setEditingKey] = useState<string | null>(null)
  const [search, setSearch] = useState('')

  const parsedEmojis = parseEmojis(emojis)
  const keyReady = isUser ? (editingKey !== null || userMatch !== null) : key.trim() !== ''
  const canSubmit = keyReady && parsedEmojis.length > 0 && !saving

  const filteredEntries = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (q === '') return entries
    return entries.filter(([triggerKey, triggerEmojis]) => {
      const name = isUser ? (userNames[triggerKey] ?? '').toLowerCase() : ''
      return (
        triggerKey.toLowerCase().includes(q) ||
        name.includes(q) ||
        triggerEmojis.some((emoji) => emoji.toLowerCase().includes(q))
      )
    })
  }, [entries, search, isUser, userNames])

  const resetForm = () => {
    setKey('')
    setEmojis('')
    setUserMatch(null)
    setEditingKey(null)
    setFieldReset((current) => current + 1)
  }

  const startEdit = (triggerKey: string, triggerEmojis: string[]) => {
    setEditingKey(triggerKey)
    setEmojis(triggerEmojis.join(' '))
    if (isUser) {
      setUserMatch({ id: triggerKey, label: userNames[triggerKey] ?? triggerKey })
    } else {
      setKey(triggerKey)
    }
    window.requestAnimationFrame(() => emojisInputRef.current?.focus())
  }

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!canSubmit) return
    const resolvedKey = isUser
      ? (userMatch?.id ?? editingKey ?? '')
      : key.trim()
    const resolvedLabel = isUser ? (userMatch?.label ?? userNames[resolvedKey]) : undefined

    if (editingKey !== null && onEdit) {
      onEdit(editingKey, resolvedKey, parsedEmojis, resolvedLabel)
    } else {
      onAdd(resolvedKey, parsedEmojis, resolvedLabel)
    }
    resetForm()
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>{isUser ? 'User triggers' : 'Text triggers'}</CardTitle>
        <CardDescription>
          {isUser
            ? 'React to every message sent by these users.'
            : 'React when a message contains one of these phrases.'}
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        <form onSubmit={handleSubmit} noValidate className="space-y-3">
          {editingKey !== null && (
            <div className="flex items-center justify-between gap-2 rounded-[3px] border border-border bg-secondary px-2.5 py-1.5 text-xs">
              <span className="truncate">
                Editing{' '}
                <strong className="font-bold">
                  {isUser ? (userNames[editingKey] ?? editingKey) : editingKey}
                </strong>
              </span>
              <Badge variant="default">Editing</Badge>
            </div>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            {isUser ? (
              editingKey !== null ? (
                <div className="space-y-1.5">
                  <label className="text-sm font-medium">User</label>
                  <div className="flex h-9 items-center gap-2 rounded-[3px] border border-separator bg-secondary/40 px-3 text-sm">
                    <span className="truncate font-medium">
                      {userNames[editingKey] ?? 'Unknown User'}
                    </span>
                    <span className="truncate font-mono text-xs text-muted-foreground">
                      {editingKey}
                    </span>
                  </div>
                </div>
              ) : (
                <EntityField
                  kind="user"
                  label="User"
                  placeholder="User ID"
                  disabled={saving}
                  clearSignal={fieldReset}
                  onResolved={setUserMatch}
                />
              )
            ) : (
              <div className="space-y-1.5">
                <label htmlFor={keyId} className="text-sm font-medium">Trigger phrase</label>
                <Input
                  id={keyId}
                  value={key}
                  placeholder="e.g. good morning"
                  autoComplete="off"
                  disabled={saving}
                  onChange={(event) => setKey(event.target.value)}
                />
              </div>
            )}
            <div className="space-y-1.5">
              <label htmlFor={emojisId} className="text-sm font-medium">Reactions</label>
              <Input
                ref={emojisInputRef}
                id={emojisId}
                value={emojis}
                placeholder="😀 🎉 (separate with spaces)"
                autoComplete="off"
                disabled={saving}
                onChange={(event) => setEmojis(event.target.value)}
              />
              <p className="text-xs text-muted-foreground">One or more emoji, separated by spaces.</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button type="submit" size="sm" disabled={!canSubmit}>
              {editingKey !== null ? (
                <CheckIcon aria-hidden="true" />
              ) : (
                <PlusIcon aria-hidden="true" />
              )}
              {editingKey !== null ? 'Save changes' : 'Add rule'}
            </Button>
            {editingKey !== null && (
              <Button type="button" variant="outline" size="sm" disabled={saving} onClick={resetForm}>
                <XIcon aria-hidden="true" />
                Cancel
              </Button>
            )}
          </div>
        </form>

        <Separator />

        {entries.length > 0 && (
          <div className="relative">
            <SearchIcon
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder={isUser ? 'Filter by user, ID or emoji…' : 'Filter triggers or emojis…'}
              aria-label={isUser ? 'Filter user triggers' : 'Filter text triggers'}
              className="pl-8 text-sm"
            />
          </div>
        )}

        <ListStates
          isLoading={false}
          isEmpty={entries.length === 0}
          emptyTitle={isUser ? 'No user triggers yet' : 'No text triggers yet'}
          emptyDescription={
            isUser
              ? 'Add a user above to react to all of their messages.'
              : 'Add a phrase above and the bot will react whenever it appears.'
          }
        >
          {filteredEntries.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-[3px] border border-dashed border-separator bg-secondary/40 py-6 text-center text-xs text-muted-foreground">
              <p>No triggers match &ldquo;{search.trim()}&rdquo;.</p>
              <Button type="button" variant="outline" size="xs" onClick={() => setSearch('')}>
                Clear search
              </Button>
            </div>
          ) : (
            <Table>
              <Table.ScrollContainer>
                <Table.Content
                  aria-label={isUser ? 'User reaction triggers' : 'Text reaction triggers'}
                  selectionMode="none"
                >
                  <Table.Header>
                    <Table.Column isRowHeader>{isUser ? 'User' : 'Trigger'}</Table.Column>
                    <Table.Column>Reactions</Table.Column>
                    <Table.Column className="w-20">
                      <span className="sr-only">Actions</span>
                    </Table.Column>
                  </Table.Header>
                  <Table.Body>
                    {filteredEntries.map(([triggerKey, triggerEmojis]) => (
                      <Table.Row key={triggerKey} id={triggerKey}>
                        <Table.Cell className="max-w-32 sm:max-w-56">
                          {isUser ? (
                            <span className="flex items-center gap-2">
                              <Avatar className="size-6">
                                <AvatarFallback className="text-xs">
                                  {(userNames[triggerKey] ?? 'U').charAt(0).toUpperCase()}
                                </AvatarFallback>
                              </Avatar>
                              <span className="min-w-0">
                                <span className="block truncate text-sm font-medium">
                                  {userNames[triggerKey] ?? 'Unknown User'}
                                </span>
                                <span className="block truncate font-mono text-xs text-muted-foreground">
                                  {triggerKey}
                                </span>
                              </span>
                            </span>
                          ) : (
                            <span className="block truncate font-medium">{triggerKey}</span>
                          )}
                        </Table.Cell>
                        <Table.Cell>
                          <span className="flex max-w-48 flex-wrap gap-1" aria-label={`${triggerEmojis.length} reactions`}>
                            {triggerEmojis.map((emoji, index) => (
                              <span
                                key={`${emoji}-${index}`}
                                className="rounded-[3px] border border-separator bg-secondary px-1.5 py-0.5 text-sm leading-5"
                              >
                                {emoji}
                              </span>
                            ))}
                          </span>
                        </Table.Cell>
                        <Table.Cell className="text-right">
                          <div className="flex items-center justify-end gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              disabled={saving}
                              aria-label={`Edit ${isUser ? userNames[triggerKey] ?? triggerKey : triggerKey}`}
                              onClick={() => startEdit(triggerKey, triggerEmojis)}
                            >
                              <PencilIcon aria-hidden="true" className="size-3.5" />
                            </Button>
                            <ConfirmDeleteButton
                              itemLabel={`"${isUser ? userNames[triggerKey] ?? triggerKey : triggerKey}"`}
                              pending={saving}
                              onConfirm={() => {
                                if (editingKey === triggerKey) resetForm()
                                onRemove(triggerKey)
                              }}
                            />
                          </div>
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
      {!isUser && entries.length > 0 && (
        <CardFooter className="text-xs text-muted-foreground">
          Matching is case-insensitive.
        </CardFooter>
      )}
    </Card>
  )
}
