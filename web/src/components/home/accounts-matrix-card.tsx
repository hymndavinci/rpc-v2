import { useState } from 'react'
import {
  BellIcon,
  LoaderCircleIcon,
  TriangleAlertIcon,
  UsersIcon,
} from 'lucide-react'
import { Table } from '@heroui/react'

import {
  useAccountsOverview,
  type AccountModulesStatus,
  type AccountOverviewItem,
} from '@/api/accounts-alerts'
import { useSwitchAccount } from '@/api/session'
import {
  Alert,
  AlertAction,
  AlertDescription,
  AlertTitle,
} from '@/components/ui/alert'
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar'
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
import { Skeleton } from '@/components/ui/skeleton'
import { StatusPill, type StatusTone } from '@/components/ui/status-badge'
import { friendlyErrorMessage } from '@/lib/errors'
import { formatNumber, formatUptime } from '@/lib/format'

import { DisconnectAlertsDialog } from './disconnect-alerts-dialog'

const MODULE_LABELS: Array<{ key: keyof AccountModulesStatus; label: string }> = [
  { key: 'rpc', label: 'RPC' },
  { key: 'stream', label: 'Stream' },
  { key: 'music', label: 'Music' },
  { key: 'afk', label: 'AFK' },
  { key: 'quest', label: 'Quest' },
  { key: 'fisher', label: 'Fisher' },
  { key: 'owo', label: 'OwO' },
  { key: 'sniper', label: 'Sniper' },
]

function initials(username: string): string {
  return username.slice(0, 2).toUpperCase()
}

function getActiveModules(modules: AccountModulesStatus): string[] {
  return MODULE_LABELS.filter((entry) => modules[entry.key]).map((entry) => entry.label)
}

function MatrixSkeleton() {
  return (
    <div aria-busy="true" aria-label="Loading accounts overview" className="space-y-2.5">
      {Array.from({ length: 3 }).map((_, index) => (
        <Skeleton key={index} className="h-10 w-full rounded-[3px]" />
      ))}
    </div>
  )
}

export function AccountsMatrixCard() {
  const { data, isPending, isError, error, refetch } = useAccountsOverview()
  const switchAccount = useSwitchAccount()
  const [alertsOpen, setAlertsOpen] = useState(false)
  const [switchingIndex, setSwitchingIndex] = useState<number | null>(null)

  const accounts: AccountOverviewItem[] = data?.accounts ?? []
  const totalCount = accounts.length
  const readyCount = accounts.filter((account) => account.connected && account.ready).length
  const healthTone: StatusTone =
    totalCount > 0 && readyCount === totalCount
      ? 'online'
      : readyCount > 0
        ? 'idle'
        : 'dnd'

  const handleSwitch = (index: number) => {
    setSwitchingIndex(index)
    switchAccount.mutate(index, {
      onSettled: () => setSwitchingIndex(null),
    })
  }

  return (
    <Card className="flex flex-col gap-0 overflow-hidden p-0">
      <CardHeader className="border-b border-separator px-4 py-3">
        <CardTitle as="h2">Accounts overview</CardTitle>
        <CardDescription className="tabular-nums">
          {isPending
            ? 'Loading multi-account status…'
            : totalCount === 0
              ? 'No configured accounts.'
              : `${readyCount} of ${totalCount} ${totalCount === 1 ? 'account' : 'accounts'} online.`}
        </CardDescription>
        <CardAction className="flex flex-wrap items-center justify-start gap-2 sm:justify-end">
          {!isPending && !isError && totalCount > 0 && (
            <StatusPill
              tone={healthTone}
              label={`${readyCount}/${totalCount} online`}
              className="tabular-nums"
            />
          )}
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => setAlertsOpen(true)}
          >
            <BellIcon aria-hidden="true" className="size-3.5" />
            Disconnect alerts
          </Button>
        </CardAction>
      </CardHeader>

      <CardContent className="p-4">
        {isPending ? (
          <MatrixSkeleton />
        ) : isError ? (
          <Alert variant="destructive">
            <TriangleAlertIcon aria-hidden="true" />
            <AlertTitle>Accounts overview unavailable</AlertTitle>
            <AlertDescription>
              {friendlyErrorMessage(error, 'Could not load account status matrix.')}
            </AlertDescription>
            <AlertAction>
              <Button type="button" variant="outline" size="sm" onClick={() => void refetch()}>
                Retry
              </Button>
            </AlertAction>
          </Alert>
        ) : accounts.length === 0 ? (
          <div
            role="status"
            className="flex flex-col items-center justify-center gap-2 rounded-[3px] border border-dashed border-border bg-secondary/30 py-8 text-center"
          >
            <UsersIcon aria-hidden="true" className="size-6 text-muted-foreground" />
            <p className="text-sm font-semibold text-foreground">No accounts connected</p>
            <p className="max-w-64 text-xs text-muted-foreground">
              Configured selfbot accounts will appear here with live gateway status and active
              modules.
            </p>
          </div>
        ) : (
          <Table className="overflow-hidden rounded-[4px] border border-border bg-card shadow-none">
            <Table.ScrollContainer>
              <Table.Content aria-label="Accounts overview matrix" selectionMode="none">
                <Table.Header>
                  <Table.Column
                    isRowHeader
                    className="border-b border-separator bg-secondary/50 px-2 font-sans text-xs font-semibold text-muted-foreground sm:px-3"
                  >
                    Account
                  </Table.Column>
                  <Table.Column className="border-b border-separator bg-secondary/50 px-2 font-sans text-xs font-semibold text-muted-foreground sm:px-3">
                    Status
                  </Table.Column>
                  <Table.Column className="hidden border-b border-separator bg-secondary/50 text-right font-sans text-xs font-semibold text-muted-foreground sm:table-cell">
                    Latency
                  </Table.Column>
                  <Table.Column className="hidden border-b border-separator bg-secondary/50 text-right font-sans text-xs font-semibold text-muted-foreground md:table-cell">
                    Servers
                  </Table.Column>
                  <Table.Column className="hidden border-b border-separator bg-secondary/50 text-right font-sans text-xs font-semibold text-muted-foreground sm:table-cell">
                    Uptime
                  </Table.Column>
                  <Table.Column className="hidden border-b border-separator bg-secondary/50 font-sans text-xs font-semibold text-muted-foreground lg:table-cell">
                    Active modules
                  </Table.Column>
                  <Table.Column className="border-b border-separator bg-secondary/50 px-2 text-right font-sans text-xs font-semibold text-muted-foreground sm:px-3">
                    Action
                  </Table.Column>
                </Table.Header>
                <Table.Body items={accounts}>
                  {(account) => {
                    const isOnline = account.connected && account.ready
                    const activeModules = getActiveModules(account.modules)
                    const isSwitchingThis =
                      switchAccount.isPending && switchingIndex === account.index

                    return (
                      <Table.Row
                        id={`acct-${account.index}`}
                        className="border-b border-separator transition-colors last:border-b-0 hover:bg-secondary/40"
                      >
                        <Table.Cell className="px-2 sm:px-3">
                          <div className="flex min-w-0 items-center gap-2 sm:gap-2.5">
                            <span className="shrink-0 font-mono text-xs font-semibold tabular-nums text-muted-foreground">
                              #{account.number}
                            </span>
                            <Avatar size="sm" className="size-6 shrink-0 rounded-[3px] border border-border">
                              {account.avatarUrl && (
                                <AvatarImage src={account.avatarUrl} alt={account.username} />
                              )}
                              <AvatarFallback className="rounded-[2px] bg-secondary font-mono text-xs font-semibold text-foreground">
                                {initials(account.username)}
                              </AvatarFallback>
                            </Avatar>
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span
                                className="max-w-24 truncate font-sans text-sm font-medium text-foreground sm:max-w-36"
                                title={account.tag ?? account.username}
                              >
                                {account.username}
                              </span>
                              {account.isMain && (
                                <span className="shrink-0 rounded-[3px] border border-border bg-secondary px-1.5 py-px font-mono text-xs font-medium text-muted-foreground">
                                  Main
                                </span>
                              )}
                            </div>
                          </div>
                        </Table.Cell>

                        <Table.Cell className="px-2 sm:px-3">
                          <StatusPill
                            tone={isOnline ? 'online' : 'dnd'}
                            label={isOnline ? 'Online' : 'Disconnected'}
                          />
                        </Table.Cell>

                        <Table.Cell className="hidden text-right font-mono text-xs font-medium tabular-nums text-foreground sm:table-cell">
                          {isOnline && account.ping >= 0 ? `${account.ping} ms` : '—'}
                        </Table.Cell>

                        <Table.Cell className="hidden text-right font-mono text-xs font-medium tabular-nums text-foreground md:table-cell">
                          {formatNumber(account.guilds)}
                        </Table.Cell>

                        <Table.Cell className="hidden text-right font-mono text-xs font-medium tabular-nums text-muted-foreground sm:table-cell">
                          {isOnline ? formatUptime(account.uptime) : '—'}
                        </Table.Cell>

                        <Table.Cell className="hidden lg:table-cell">
                          {activeModules.length === 0 ? (
                            <span className="text-xs text-muted-foreground">Idle</span>
                          ) : (
                            <div className="flex flex-wrap gap-1">
                              {activeModules.map((mod) => (
                                <span
                                  key={mod}
                                  className="rounded-[3px] border border-border bg-secondary px-1.5 py-0.5 font-mono text-xs leading-none font-medium text-foreground"
                                >
                                  {mod}
                                </span>
                              ))}
                            </div>
                          )}
                        </Table.Cell>

                        <Table.Cell className="px-2 text-right sm:px-3">
                          {account.isActive ? (
                            <Badge variant="secondary" className="font-mono text-xs">
                              Active
                            </Badge>
                          ) : (
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              disabled={switchAccount.isPending}
                              onClick={() => handleSwitch(account.index)}
                            >
                              {isSwitchingThis && (
                                <LoaderCircleIcon aria-hidden="true" className="size-3 animate-spin" />
                              )}
                              Switch
                            </Button>
                          )}
                        </Table.Cell>
                      </Table.Row>
                    )
                  }}
                </Table.Body>
              </Table.Content>
            </Table.ScrollContainer>
          </Table>
        )}
      </CardContent>

      <DisconnectAlertsDialog open={alertsOpen} onOpenChange={setAlertsOpen} />
    </Card>
  )
}
