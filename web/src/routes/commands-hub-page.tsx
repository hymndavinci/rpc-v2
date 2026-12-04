import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRightIcon, Gamepad2Icon, SearchIcon, XIcon } from 'lucide-react'

import { NAV_ITEMS } from '@/components/layout/nav-config'
import type { NavItem } from '@/components/layout/nav-config'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

type FilterCategory = 'All' | 'Messaging & Rules' | 'Automation & Voice'
type DirectoryGroupId = 'messaging' | 'scheduling' | 'presence'

interface ModuleMeta {
  filter: Exclude<FilterCategory, 'All'>
  group: DirectoryGroupId
  tag: string
}

const FILTER_CATEGORIES: readonly FilterCategory[] = [
  'All',
  'Messaging & Rules',
  'Automation & Voice',
]

const DIRECTORY_GROUPS: readonly { id: DirectoryGroupId; label: string }[] = [
  { id: 'messaging', label: 'Messaging & Triggers' },
  { id: 'scheduling', label: 'Scheduling & Moderation' },
  { id: 'presence', label: 'Presence & Voice' },
]

const MODULE_META_BY_PATH: Record<string, ModuleMeta> = {
  '/commands/clipboard': {
    filter: 'Messaging & Rules',
    group: 'messaging',
    tag: 'Messaging',
  },
  '/commands/reaction': {
    filter: 'Messaging & Rules',
    group: 'messaging',
    tag: 'Triggers',
  },
  '/commands/mirror': {
    filter: 'Messaging & Rules',
    group: 'messaging',
    tag: 'Messaging',
  },
  '/commands/auto-msg': {
    filter: 'Messaging & Rules',
    group: 'scheduling',
    tag: 'Scheduling',
  },
  '/commands/timed-msg': {
    filter: 'Messaging & Rules',
    group: 'scheduling',
    tag: 'Scheduling',
  },
  '/commands/allowed': {
    filter: 'Messaging & Rules',
    group: 'scheduling',
    tag: 'Access',
  },
  '/commands/rpc': {
    filter: 'Automation & Voice',
    group: 'presence',
    tag: 'Presence',
  },
  '/commands/welcomer': {
    filter: 'Automation & Voice',
    group: 'presence',
    tag: 'Onboarding',
  },
  '/commands/recorder': {
    filter: 'Automation & Voice',
    group: 'presence',
    tag: 'Voice',
  },
}

const DEFAULT_META: ModuleMeta = {
  filter: 'Automation & Voice',
  group: 'presence',
  tag: 'Module',
}

function resolveMeta(path: string): ModuleMeta {
  return MODULE_META_BY_PATH[path] ?? DEFAULT_META
}

// Match by exact path: "first item that happens to have children" would
// silently re-point this hub at the wrong section if nav order changes.
const COMMANDS_SECTION = NAV_ITEMS.find((item) => item.path === '/commands')
const COMMAND_MODULES: readonly NavItem[] = COMMANDS_SECTION?.children ?? []

interface DirectoryEntry {
  item: NavItem
  meta: ModuleMeta
}

function CommandRow({ item, meta }: DirectoryEntry) {
  return (
    <li>
      <Link
        to={item.path}
        className="group flex items-center justify-between gap-4 px-4 py-3 transition-colors hover:bg-secondary/60 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <item.icon
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground transition-colors group-hover:text-foreground"
          />
          <div className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-foreground">
              {item.title}
            </span>
            {item.description && (
              <p className="truncate text-xs text-muted-foreground">
                {item.description}
              </p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2.5">
          <Badge variant="outline">{meta.tag}</Badge>
          <ChevronRightIcon
            aria-hidden="true"
            className="size-4 text-muted-foreground transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-foreground"
          />
        </div>
      </Link>
    </li>
  )
}

export function CommandsHubPage() {
  const [query, setQuery] = useState('')
  const [activeCategory, setActiveCategory] = useState<FilterCategory>('All')

  const entries = useMemo<DirectoryEntry[]>(
    () =>
      COMMAND_MODULES.map((item) => ({
        item,
        meta: resolveMeta(item.path),
      })),
    [],
  )

  const filteredEntries = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase()
    return entries.filter(({ item, meta }) => {
      if (activeCategory !== 'All' && meta.filter !== activeCategory) return false
      if (!normalizedQuery) return true
      return (
        item.title.toLowerCase().includes(normalizedQuery) ||
        (item.description ?? '').toLowerCase().includes(normalizedQuery) ||
        meta.tag.toLowerCase().includes(normalizedQuery) ||
        meta.filter.toLowerCase().includes(normalizedQuery)
      )
    })
  }, [entries, query, activeCategory])

  const groupedSections = useMemo(
    () =>
      DIRECTORY_GROUPS.map((group) => ({
        ...group,
        items: filteredEntries.filter((entry) => entry.meta.group === group.id),
      })).filter((group) => group.items.length > 0),
    [filteredEntries],
  )

  const hasFilters = query.trim() !== '' || activeCategory !== 'All'

  return (
    <>
      <header className="space-y-4 border-b border-border pb-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-heading text-2xl font-semibold tracking-tight text-foreground sm:text-[26px]">
              Commands
            </h1>
            <p className="mt-1 max-w-xl text-sm text-muted-foreground">
              Automation modules and account utilities. Select a module to
              manage its configuration.
            </p>
          </div>
          {COMMAND_MODULES.length > 0 && (
            <Badge variant="secondary" className="font-mono tabular-nums">
              {hasFilters
                ? `${filteredEntries.length} of ${COMMAND_MODULES.length} modules`
                : `${COMMAND_MODULES.length} modules`}
            </Badge>
          )}
        </div>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative w-full sm:max-w-xs">
            <SearchIcon
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 z-10 size-3.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search command modules…"
              aria-label="Search command modules"
              className="pl-8 pr-8"
            />
            {query !== '' && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => setQuery('')}
                className="absolute top-1/2 right-2 z-10 -translate-y-1/2 rounded-[3px] p-0.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <XIcon aria-hidden="true" className="size-3.5" />
              </button>
            )}
          </div>

          <div
            role="group"
            aria-label="Filter by category"
            className="inline-flex flex-wrap items-center gap-1 rounded-[4px] border border-border bg-secondary p-0.5"
          >
            {FILTER_CATEGORIES.map((category) => {
              const selected = activeCategory === category
              return (
                <button
                  key={category}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setActiveCategory(category)}
                  className={cn(
                    'rounded-[3px] px-3 py-1 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                    selected
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:bg-card/70 hover:text-foreground',
                  )}
                >
                  {category}
                </button>
              )
            })}
          </div>
        </div>
      </header>

      {!hasFilters && (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-[3px] border border-separator bg-secondary/40 px-3.5 py-2 text-xs text-muted-foreground">
          <div className="flex items-center gap-2">
            <Gamepad2Icon aria-hidden="true" className="size-3.5 shrink-0 text-foreground" />
            <span>
              Looking for custom Discord activity, images, and profile buttons?
            </span>
          </div>
          <Link
            to="/commands/rpc"
            className="inline-flex items-center gap-1 rounded-[3px] font-medium text-foreground underline decoration-border underline-offset-4 transition-colors hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            Rich Presence (RPC)
            <ChevronRightIcon aria-hidden="true" className="size-3.5" />
          </Link>
        </div>
      )}

      {filteredEntries.length === 0 ? (
        <div
          role="status"
          className="mt-5 flex flex-col items-center justify-center gap-2 rounded-[4px] border border-dashed border-border bg-card px-4 py-10 text-center"
        >
          <p className="text-sm font-semibold text-foreground">
            No matching command modules
          </p>
          <p className="max-w-sm text-xs text-muted-foreground">
            Try a different search term or switch back to all categories.
          </p>
          <Button
            type="button"
            variant="outline"
            size="xs"
            className="mt-1"
            onClick={() => {
              setQuery('')
              setActiveCategory('All')
            }}
          >
            Reset filters
          </Button>
        </div>
      ) : (
        <div
          aria-busy={COMMAND_MODULES.length === 0}
          className="mt-5 space-y-5"
        >
          {groupedSections.map((group) => (
            <section key={group.id} aria-labelledby={`commands-group-${group.id}`}>
              <div className="mb-2 flex items-center justify-between">
                <h2
                  id={`commands-group-${group.id}`}
                  className="text-xs font-semibold text-muted-foreground"
                >
                  {group.label}
                </h2>
                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                  {group.items.length}
                </span>
              </div>
              <Card className="overflow-hidden p-0">
                <ul className="divide-y divide-separator">
                  {group.items.map(({ item, meta }) => (
                    <CommandRow key={item.path} item={item} meta={meta} />
                  ))}
                </ul>
              </Card>
            </section>
          ))}
        </div>
      )}
    </>
  )
}
