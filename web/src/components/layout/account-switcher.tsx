import { useNavigate } from 'react-router-dom'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { CheckIcon, ChevronDownIcon, LoaderCircleIcon, LogOutIcon } from 'lucide-react'
import { Dropdown, Header, Separator, buttonVariants, toast } from '@heroui/react'

import { api } from '@/api/client'
import { friendlyErrorMessage } from '@/lib/errors'
import {
  SESSION_QUERY_KEY,
  type SessionAccount,
  type SessionData,
} from '@/api/session'
import { Avatar, AvatarBadge, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
import { cn } from '@/lib/utils'

function initials(username: string): string {
  return username.slice(0, 2).toUpperCase()
}

function statusDotClass(status: string | null | undefined, ready = true): string {
  if (!ready) return 'bg-status-offline'
  switch ((status ?? '').toLowerCase()) {
    case 'online':
      return 'bg-status-online'
    case 'idle':
      return 'bg-status-idle'
    case 'dnd':
      return 'bg-status-dnd'
    default:
      return 'bg-status-offline'
  }
}

function findAccount(session: SessionData, index: number | null): SessionAccount | undefined {
  if (index === null) return undefined
  return session.accounts.find((account) => account.index === index)
}

async function switchAccount(index: number) {
  await api.post('/switch-account', { index })
}

export function AccountSwitcher({ session }: { session: SessionData }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const switchMutation = useMutation({
    mutationFn: switchAccount,
    onSuccess: async (_data, index) => {
      await queryClient.cancelQueries()
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'session' })
      await queryClient.refetchQueries({ queryKey: SESSION_QUERY_KEY })
      await queryClient.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'session' })
      toast.success(
        `Switched to ${findAccount(session, index)?.username ?? `token ${index + 1}`}`,
      )
    },
    onError: (error: Error) => {
      toast.danger(friendlyErrorMessage(error, 'Failed to switch account'))
    },
  })

  const logoutMutation = useMutation({
    mutationFn: () => api.post('/api/logout'),
    onSettled: () => {
      queryClient.setQueryData(SESSION_QUERY_KEY, { status: 'unauthenticated' })
      queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== 'session' })
      navigate('/login', { replace: true })
    },
    onError: (error: Error) => {
      toast.danger(friendlyErrorMessage(error, 'Logout failed'))
    },
  })

  const active =
    findAccount(session, session.activeAccount) ?? session.accounts[0] ?? null
  const displayName = active?.username ?? session.username
  const displayAvatar = active?.avatarUrl ?? session.avatarUrl
  const displayStatus = session.status ?? active?.status ?? 'online'
  const displayReady = active ? active.ready : true
  const isBusy = switchMutation.isPending || logoutMutation.isPending

  return (
    <Dropdown>
      <Dropdown.Trigger
        className={cn(
          buttonVariants({ variant: 'ghost', size: 'sm' }),
          // .dropdown__trigger sets inline-block (same specificity as .button,
          // later in the stylesheet), which stacks avatar/name/chevron
          // vertically. Utilities win over the components layer.
          'inline-flex items-center gap-2',
        )}
        aria-label="Account menu"
      >
        <span className="relative inline-flex shrink-0">
          <Avatar size="sm" className="size-5">
            {displayAvatar && <AvatarImage src={displayAvatar} alt={displayName} />}
            <AvatarFallback className="text-[10px]">
              {initials(displayName)}
            </AvatarFallback>
          </Avatar>
          <AvatarBadge
            aria-hidden="true"
            className={cn('size-2', statusDotClass(displayStatus, displayReady))}
          />
        </span>
        <span className="max-w-28 truncate font-normal">{displayName}</span>
        {isBusy ? (
          <LoaderCircleIcon
            aria-hidden="true"
            className="size-3.5 animate-spin text-muted-foreground"
          />
        ) : (
          <ChevronDownIcon
            aria-hidden="true"
            className="size-3 text-muted-foreground"
          />
        )}
      </Dropdown.Trigger>
      <Dropdown.Popover placement="bottom end" className="min-w-60">
        <Dropdown.Menu>
          {session.accounts.length > 0 && (
            <Dropdown.Section>
              <Header>Accounts</Header>
              {session.accounts.map((account) => {
                const isActive = active?.index === account.index
                const avatarSrc =
                  account.avatarUrl ?? (isActive ? session.avatarUrl : null)
                return (
                  <Dropdown.Item
                    key={account.index}
                    id={`account-${account.index}`}
                    textValue={account.username}
                    isDisabled={isBusy}
                    onAction={() => {
                      if (!isActive) switchMutation.mutate(account.index)
                    }}
                  >
                    <CheckIcon
                      aria-hidden="true"
                      className={cn('size-3.5 shrink-0', !isActive && 'opacity-0')}
                    />
                    <span className="relative inline-flex shrink-0">
                      <Avatar size="sm" className="size-5">
                        {avatarSrc && (
                          <AvatarImage src={avatarSrc} alt={account.username} />
                        )}
                        <AvatarFallback className="text-[9px]">
                          {initials(account.username)}
                        </AvatarFallback>
                      </Avatar>
                      <AvatarBadge
                        aria-hidden="true"
                        className={cn(
                          'size-1.5 ring-1',
                          account.ready ? 'bg-status-online' : 'bg-status-offline',
                        )}
                      />
                    </span>
                    <span className="max-w-28 truncate">{account.username}</span>
                    {account.isMain && (
                      <span className="rounded bg-primary/15 px-1 py-px text-[9px] font-medium text-primary">
                        Main
                      </span>
                    )}
                    <span className="ml-auto pl-2 font-mono text-[10px] text-muted-foreground">
                      TOKEN_{account.index + 1}
                    </span>
                  </Dropdown.Item>
                )
              })}
            </Dropdown.Section>
          )}

          {session.accounts.length > 0 && <Separator className="my-1" />}

          <Dropdown.Section>
            <Dropdown.Item
              id="logout"
              variant="danger"
              textValue="Log out"
              isDisabled={logoutMutation.isPending}
              onAction={() => logoutMutation.mutate()}
            >
              {logoutMutation.isPending ? (
                <LoaderCircleIcon aria-hidden="true" className="size-3.5 shrink-0 animate-spin" />
              ) : (
                <LogOutIcon aria-hidden="true" className="size-3.5 shrink-0" />
              )}
              <span>{logoutMutation.isPending ? 'Logging out\u2026' : 'Log out'}</span>
            </Dropdown.Item>
          </Dropdown.Section>
        </Dropdown.Menu>
      </Dropdown.Popover>
    </Dropdown>
  )
}
