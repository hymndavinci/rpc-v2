import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useMutation } from '@tanstack/react-query'
import {
  CheckCircle2Icon,
  CheckIcon,
  ChevronDownIcon,
  CrownIcon,
  LoaderCircleIcon,
  SearchIcon,
  ServerIcon,
  ShieldCheckIcon,
  XCircleIcon,
} from 'lucide-react'

import {
  fetchClonerGuild,
  useDiscordGuilds,
  type ClonerGuildInfo,
  type ClonerGuildOption,
} from '@/api/cloner'
import { useSession } from '@/api/session'
import { friendlyErrorMessage } from '@/lib/errors'
import { Badge } from '@/components/ui/badge'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'

const SNOWFLAKE_PATTERN = /^\d{5,21}$/
const VALIDATION_DEBOUNCE_MS = 450

type FieldStatus =
  | { state: 'idle' }
  | { state: 'checking' }
  | { state: 'valid'; info: ClonerGuildInfo }
  | { state: 'invalid'; message: string }

interface GuildIdFieldProps {
  role: 'source' | 'target'
  label: string
  hint?: string
  disabled?: boolean
  value: string
  onValueChange: (value: string) => void
  /** Reports the resolved guild, or null whenever the field is not valid. */
  onResolved: (info: ClonerGuildInfo | null) => void
}

function CachedGuildPicker({
  role,
  guilds,
  isPending,
  selectedId,
  disabled,
  onSelect,
}: {
  role: 'source' | 'target'
  guilds: ClonerGuildOption[]
  isPending: boolean
  selectedId: string
  disabled: boolean
  onSelect: (guildId: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')
  const containerRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)

  const selectedGuild = useMemo(
    () => guilds.find((guild) => guild.id === selectedId) ?? null,
    [guilds, selectedId],
  )

  const filteredGuilds = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (!query) return guilds
    return guilds.filter(
      (guild) =>
        guild.name.toLowerCase().includes(query) ||
        guild.id.toLowerCase().includes(query),
    )
  }, [guilds, search])

  useEffect(() => {
    if (!open) return
    searchInputRef.current?.focus()

    function handlePointerDown(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false)
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false)
      }
    }

    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [open])

  if (!isPending && guilds.length === 0) return null

  return (
    <div ref={containerRef} className="relative mt-1.5">
      <button
        type="button"
        disabled={disabled || isPending}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={`Choose ${role} server from cached servers`}
        onClick={() => setOpen((prev) => !prev)}
        className={cn(
          'flex h-9 w-full items-center justify-between gap-2 rounded-[3px] border border-input bg-field-background px-3 text-left text-sm font-medium transition-colors',
          'hover:bg-secondary/40 focus-visible:border-ring focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50',
        )}
      >
        <span className="flex min-w-0 items-center gap-2">
          {selectedGuild?.icon ? (
            <img
              src={selectedGuild.icon}
              alt=""
              className="size-4 shrink-0 rounded-[3px] border border-separator object-cover"
            />
          ) : (
            <ServerIcon aria-hidden="true" className="size-3.5 shrink-0 text-muted-foreground" />
          )}
          <span className={cn('truncate', !selectedGuild && 'text-muted-foreground')}>
            {isPending
              ? 'Loading cached servers…'
              : selectedGuild
                ? selectedGuild.name
                : `Pick a cached server (${guilds.length})…`}
          </span>
        </span>
        <ChevronDownIcon
          aria-hidden="true"
          className={cn(
            'size-4 shrink-0 text-muted-foreground transition-transform',
            open && 'rotate-180',
          )}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label={`Cached ${role} servers`}
          className="absolute z-30 mt-1.5 w-full rounded-[4px] border border-border bg-popover p-1.5 text-popover-foreground shadow-md"
        >
          <div className="relative mb-1.5">
            <SearchIcon
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              ref={searchInputRef}
              type="text"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search servers by name or ID…"
              aria-label={`Search cached ${role} servers`}
              className="h-8 pl-8 text-xs"
            />
          </div>

          <div className="max-h-52 space-y-0.5 overflow-y-auto">
            {filteredGuilds.length === 0 ? (
              <p className="px-2.5 py-3 text-center text-xs text-muted-foreground">
                No matching cached servers.
              </p>
            ) : (
              filteredGuilds.map((guild) => {
                const isSelected = guild.id === selectedId
                return (
                  <button
                    key={guild.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      onSelect(guild.id)
                      setOpen(false)
                      setSearch('')
                    }}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded-[3px] border px-2 py-1.5 text-left text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                      isSelected
                        ? 'border-border/30 bg-primary text-primary-foreground'
                        : 'border-transparent hover:bg-secondary',
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      {guild.icon ? (
                        <img
                          src={guild.icon}
                          alt=""
                          className="size-5 shrink-0 rounded-[3px] border border-separator object-cover"
                        />
                      ) : (
                        <span
                          aria-hidden="true"
                          className={cn(
                            'flex size-5 shrink-0 items-center justify-center rounded-[3px] border border-separator text-xs font-semibold uppercase',
                            isSelected
                              ? 'bg-primary-foreground text-primary'
                              : 'bg-secondary text-foreground',
                          )}
                        >
                          {guild.name.slice(0, 1)}
                        </span>
                      )}
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{guild.name}</span>
                        <span
                          className={cn(
                            'block truncate font-mono text-xs',
                            isSelected ? 'text-primary-foreground/80' : 'text-muted-foreground',
                          )}
                        >
                          {guild.id}
                        </span>
                      </span>
                    </span>
                    {isSelected && (
                      <CheckIcon aria-hidden="true" className="size-3.5 shrink-0 text-primary-foreground" />
                    )}
                  </button>
                )
              })
            )}
          </div>
        </div>
      )}
    </div>
  )
}

/**
 * Cached-server selector + raw Snowflake input validated against
 * POST /api/cloner/fetch with a debounce. Controlled so the wizard keeps IDs
 * when navigating Back/Next.
 */
export function GuildIdField({
  role,
  label,
  hint,
  disabled = false,
  value,
  onValueChange,
  onResolved,
}: GuildIdFieldProps) {
  const inputId = useId()
  const { data: session } = useSession()
  const activeAccount = session?.status === 'authenticated' ? session.data.activeAccount : null
  const guildsQuery = useDiscordGuilds(activeAccount)
  const trimmedId = value.trim()
  const [asyncResult, setAsyncResult] = useState<
    | { id: string; state: 'valid'; info: ClonerGuildInfo }
    | { id: string; state: 'invalid'; message: string }
    | null
  >(null)
  const [prevTrimmedId, setPrevTrimmedId] = useState(trimmedId)
  if (trimmedId !== prevTrimmedId) {
    setPrevTrimmedId(trimmedId)
    if (asyncResult !== null) {
      setAsyncResult(null)
    }
  }
  const latestIdRef = useRef(trimmedId)
  const resolvedRef = useRef(onResolved)

  useEffect(() => {
    resolvedRef.current = onResolved
  }, [onResolved])

  const { mutate: runLookup } = useMutation({
    mutationFn: fetchClonerGuild,
    onSuccess: (info, id) => {
      if (latestIdRef.current !== id) return
      setAsyncResult({ id, state: 'valid', info })
      resolvedRef.current(info)
    },
    onError: (error, id) => {
      if (latestIdRef.current !== id) return
      setAsyncResult({
        id,
        state: 'invalid',
        message: friendlyErrorMessage(error, 'Server not found.'),
      })
      resolvedRef.current(null)
    },
  })

  useEffect(() => {
    latestIdRef.current = trimmedId
    if (!SNOWFLAKE_PATTERN.test(trimmedId)) {
      resolvedRef.current(null)
      return
    }
    resolvedRef.current(null)
    const timer = setTimeout(() => runLookup(trimmedId), VALIDATION_DEBOUNCE_MS)
    return () => clearTimeout(timer)
  }, [trimmedId, runLookup])

  const status: FieldStatus = !SNOWFLAKE_PATTERN.test(trimmedId)
    ? { state: 'idle' }
    : asyncResult?.id === trimmedId
      ? asyncResult.state === 'valid'
        ? { state: 'valid', info: asyncResult.info }
        : { state: 'invalid', message: asyncResult.message }
      : { state: 'checking' }

  return (
    <div className="w-full">
      <Label htmlFor={inputId}>{label}</Label>

      <CachedGuildPicker
        role={role}
        guilds={guildsQuery.data ?? []}
        isPending={guildsQuery.isPending}
        selectedId={value.trim()}
        disabled={disabled}
        onSelect={onValueChange}
      />

      <Input
        id={inputId}
        className="mt-2 font-mono text-sm"
        value={value}
        placeholder="Or paste 18-digit Server ID"
        inputMode="numeric"
        autoComplete="off"
        spellCheck={false}
        disabled={disabled}
        aria-label={`${role} server ID`}
        onChange={(event) => onValueChange(event.target.value)}
      />
      <div aria-live="polite" className="mt-1.5 flex min-h-5 flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        {status.state === 'idle' && hint && <span className="text-muted-foreground">{hint}</span>}
        {status.state === 'checking' && (
          <>
            <Badge variant="secondary">
              <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
              Checking…
            </Badge>
            <span className="text-muted-foreground">Looking up server</span>
          </>
        )}
        {status.state === 'valid' && (
          <>
            <Badge variant="outline" className="bg-success text-success-foreground">
              <CheckCircle2Icon aria-hidden="true" />
              Valid
            </Badge>
            <span className="min-w-0 truncate font-medium">{status.info.name}</span>
            {status.info.isAdmin ? (
              <Badge variant="secondary">
                {status.info.isOwner ? (
                  <CrownIcon aria-hidden="true" />
                ) : (
                  <ShieldCheckIcon aria-hidden="true" />
                )}
                {status.info.isOwner ? 'Owner' : 'Administrator'}
              </Badge>
            ) : (
              <span className="text-muted-foreground">No Administrator permission</span>
            )}
          </>
        )}
        {status.state === 'invalid' && (
          <>
            <Badge variant="destructive">
              <XCircleIcon aria-hidden="true" />
              Invalid
            </Badge>
            <span className="min-w-0 truncate text-muted-foreground">{status.message}</span>
          </>
        )}
      </div>
    </div>
  )
}
