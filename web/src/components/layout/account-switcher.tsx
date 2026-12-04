import { CheckIcon, ChevronDownIcon, LoaderCircleIcon, LogOutIcon } from 'lucide-react'
import { Dropdown, Header, Separator, buttonVariants } from '@heroui/react'

import {
  useLogout,
  useSwitchAccount,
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

export function AccountSwitcher({ session }: { session: SessionData }) {
  const switchMutation = useSwitchAccount()
  const logoutMutation = useLogout()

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
          buttonVariants({ variant: 'outline', size: 'sm' }),
          // .dropdown__trigger sets inline-block (same specificity as .button,
          // later in the stylesheet), which stacks avatar/name/chevron
          // vertically. Utilities win over the components layer.
          'inline-flex h-8 items-center gap-1.5 rounded-[3px] border border-border bg-card px-2 font-sans text-xs font-medium text-foreground shadow-none transition-colors duration-150 hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring data-[focus-visible=true]:outline-2 data-[focus-visible=true]:outline-offset-2 data-[focus-visible=true]:outline-ring sm:gap-2 sm:px-2.5',
        )}
        aria-label="Account menu"
      >
        <span className="relative inline-flex shrink-0">
          <Avatar size="sm" className="size-5 rounded-[3px] border border-border">
            {displayAvatar && <AvatarImage src={displayAvatar} alt={displayName} />}
            <AvatarFallback className="rounded-[3px] bg-secondary font-mono text-xs font-semibold text-foreground">
              {initials(displayName)}
            </AvatarFallback>
          </Avatar>
          <AvatarBadge
            aria-hidden="true"
            className={cn(
              'size-1.5 rounded-[1px] ring-1 ring-card',
              statusDotClass(displayStatus, displayReady),
            )}
          />
        </span>
        <span className="hidden max-w-28 truncate text-xs font-medium text-foreground sm:inline">
          {displayName}
        </span>
        {isBusy ? (
          <LoaderCircleIcon
            aria-hidden="true"
            className="size-3.5 animate-spin text-muted-foreground"
          />
        ) : (
          <ChevronDownIcon
            aria-hidden="true"
            className="size-3.5 text-muted-foreground"
          />
        )}
      </Dropdown.Trigger>
      <Dropdown.Popover
        placement="bottom end"
        className="min-w-64 rounded-[4px] border border-border bg-popover p-1 shadow-[0_8px_24px_-6px_rgba(17,19,21,0.16)]"
      >
        <Dropdown.Menu>
          {session.accounts.length > 0 && (
            <Dropdown.Section>
              <Header className="px-2 py-1.5 text-xs font-semibold text-muted-foreground">
                Accounts
              </Header>
              {session.accounts.map((account) => {
                const isActive = active?.index === account.index
                const avatarSrc =
                  account.avatarUrl ?? (isActive ? session.avatarUrl : null)
                const accountLabel = `Account ${account.index + 1}`
                return (
                  <Dropdown.Item
                    key={account.index}
                    id={`account-${account.index}`}
                    textValue={`${account.username} ${accountLabel}`}
                    isDisabled={isBusy}
                    className={cn(
                      'rounded-[3px] text-xs font-medium text-foreground transition-colors duration-150 hover:bg-secondary focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring data-[focus-visible=true]:outline-2 data-[focus-visible=true]:outline-offset-1 data-[focus-visible=true]:outline-ring',
                      isActive && 'bg-secondary font-semibold text-foreground',
                    )}
                    onAction={() => {
                      if (!isActive) switchMutation.mutate(account.index)
                    }}
                  >
                    <CheckIcon
                      aria-hidden="true"
                      className={cn('size-3.5 shrink-0', !isActive && 'opacity-0')}
                    />
                    <span className="relative inline-flex shrink-0">
                      <Avatar size="sm" className="size-5 rounded-[3px] border border-border">
                        {avatarSrc && (
                          <AvatarImage src={avatarSrc} alt={account.username} />
                        )}
                        <AvatarFallback className="rounded-[3px] bg-secondary font-mono text-xs font-semibold text-foreground">
                          {initials(account.username)}
                        </AvatarFallback>
                      </Avatar>
                      <AvatarBadge
                        aria-hidden="true"
                        className={cn(
                          'size-1.5 rounded-[1px] ring-1 ring-card',
                          account.ready ? 'bg-status-online' : 'bg-status-offline',
                        )}
                      />
                    </span>
                    <span className="max-w-28 truncate">{account.username}</span>
                    {account.isMain && (
                      <span className="rounded-[3px] border border-border bg-card px-1.5 py-0.5 text-xs leading-none font-medium text-muted-foreground">
                        Main
                      </span>
                    )}
                    <span className="ml-auto pl-2 font-mono text-xs text-muted-foreground tabular-nums">
                      {accountLabel}
                    </span>
                  </Dropdown.Item>
                )
              })}
            </Dropdown.Section>
          )}

          {session.accounts.length > 0 && (
            <Separator className="my-1 h-px bg-separator" />
          )}

          <Dropdown.Section>
            <Dropdown.Item
              id="logout"
              variant="danger"
              textValue="Log out"
              isDisabled={logoutMutation.isPending}
              className="rounded-[3px] text-xs font-medium focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-ring data-[focus-visible=true]:outline-2 data-[focus-visible=true]:outline-offset-1 data-[focus-visible=true]:outline-ring"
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
