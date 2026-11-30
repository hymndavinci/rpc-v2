import { useMemo, useState } from 'react'
import { Chip } from '@heroui/react'
import type { ChipVariants } from '@heroui/react'
import { Link } from 'react-router-dom'
import { ArrowRightIcon, SearchIcon, XIcon } from 'lucide-react'

import { NAV_ITEMS } from '@/components/layout/nav-config'
import type { NavItem } from '@/components/layout/nav-config'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

type CommandCategory = 'Presence' | 'Automation' | 'Messaging' | 'Voice' | 'Security'

const CATEGORIES: readonly CommandCategory[] = [
  'Presence',
  'Automation',
  'Messaging',
  'Voice',
  'Security',
]

const CATEGORY_COLOR: Record<CommandCategory, ChipVariants['color']> = {
  Presence: 'accent',
  Automation: 'success',
  Messaging: 'default',
  Voice: 'warning',
  Security: 'danger',
}

const MODULE_CATEGORY_BY_PATH: Record<string, CommandCategory> = {
  '/commands/rpc': 'Presence',
  '/commands/reaction': 'Automation',
  '/commands/mirror': 'Automation',
  '/commands/welcomer': 'Automation',
  '/commands/clipboard': 'Messaging',
  '/commands/auto-msg': 'Messaging',
  '/commands/timed-msg': 'Messaging',
  '/commands/recorder': 'Voice',
  '/commands/allowed': 'Security',
}

function resolveCategory(path: string): CommandCategory {
  return MODULE_CATEGORY_BY_PATH[path] ?? 'Automation'
}

// Match by exact path: "first item that happens to have children" would
// silently re-point this hub at the wrong section if nav order changes.
const COMMANDS_SECTION = NAV_ITEMS.find((item) => item.path === '/commands')
const COMMAND_CARDS: readonly NavItem[] = COMMANDS_SECTION?.children ?? []

function CommandCard({ item, category }: { item: NavItem; category: CommandCategory }) {
  return (
    <Link
      to={item.path}
      className="group flex flex-col rounded-lg border bg-card p-3 outline-none transition-colors hover:border-accent/50 hover:bg-accent-soft/40 focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <span className="flex items-center gap-2.5">
        <span
          aria-hidden="true"
          className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-default"
        >
          <item.icon className="size-4 text-muted-foreground" />
        </span>
        <span className="text-sm font-medium">{item.title}</span>
        <ArrowRightIcon
          aria-hidden="true"
          className="ml-auto size-3.5 shrink-0 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
        />
      </span>
      {item.description && (
        <p className="mt-2 flex-1 text-[13px] leading-relaxed text-muted-foreground">
          {item.description}
        </p>
      )}
      <div className="mt-3 flex items-center justify-between border-t border-separator pt-2.5">
        <Chip color={CATEGORY_COLOR[category]} variant="soft" size="sm">
          {category}
        </Chip>
        <span className="text-[11px] font-medium text-muted-foreground transition-colors group-hover:text-foreground">
          Configure
        </span>
      </div>
    </Link>
  )
}

export function CommandsHubPage() {
  const [query, setQuery] = useState('')
  const [activeCategory, setActiveCategory] = useState<CommandCategory | 'All'>('All')

  const cards = useMemo(
    () =>
      COMMAND_CARDS.map((item) => ({
        item,
        category: resolveCategory(item.path),
      })),
    [],
  )

  const filteredCards = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase()
    return cards.filter(({ item, category }) => {
      if (activeCategory !== 'All' && category !== activeCategory) return false
      if (!normalizedQuery) return true
      return (
        item.title.toLowerCase().includes(normalizedQuery) ||
        (item.description ?? '').toLowerCase().includes(normalizedQuery) ||
        category.toLowerCase().includes(normalizedQuery)
      )
    })
  }, [cards, query, activeCategory])

  const hasFilters = query.trim() !== '' || activeCategory !== 'All'

  return (
    <>
      <header className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-xl font-semibold tracking-tight">Commands</h1>
            <p className="mt-1 max-w-xl text-sm text-muted-foreground">
              Automation modules and account utilities. Pick a section to manage
              its configuration.
            </p>
          </div>
          {COMMAND_CARDS.length > 0 && (
            <Chip color="default" variant="soft" size="sm">
              {hasFilters
                ? `${filteredCards.length} of ${COMMAND_CARDS.length} modules`
                : `${COMMAND_CARDS.length} modules`}
            </Chip>
          )}
        </div>

        <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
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
                className="absolute top-1/2 right-2 z-10 -translate-y-1/2 rounded p-0.5 text-muted-foreground transition-colors hover:bg-default hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <XIcon aria-hidden="true" className="size-3.5" />
              </button>
            )}
          </div>

          <div
            role="group"
            aria-label="Filter by category"
            className="flex flex-wrap items-center gap-1.5"
          >
            {(['All', ...CATEGORIES] as const).map((category) => {
              const selected = activeCategory === category
              return (
                <button
                  key={category}
                  type="button"
                  aria-pressed={selected}
                  onClick={() => setActiveCategory(category)}
                  className={cn(
                    'rounded-full border px-2.5 py-1 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                    selected
                      ? 'border-accent/50 bg-accent-soft text-accent'
                      : 'border-border bg-card text-muted-foreground hover:border-accent/30 hover:text-foreground',
                  )}
                >
                  {category}
                </button>
              )
            })}
          </div>
        </div>
      </header>

      {filteredCards.length === 0 ? (
        <div
          role="status"
          className="mt-4 flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed bg-card/40 px-4 py-10 text-center"
        >
          <p className="text-sm font-medium">No matching command modules</p>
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
          aria-busy={COMMAND_CARDS.length === 0}
          className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3"
        >
          {filteredCards.map(({ item, category }) => (
            <CommandCard key={item.path} item={item} category={category} />
          ))}
        </div>
      )}
    </>
  )
}
