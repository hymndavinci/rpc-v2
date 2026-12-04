import { useMemo, useState } from 'react'
import { Table } from '@heroui/react'
import {
  DownloadIcon,
  HardDriveIcon,
  HeadphonesIcon,
  RadioIcon,
  SearchIcon,
  XIcon,
} from 'lucide-react'

import { downloadRecordingUrl, type RecordingMeta } from '@/api/recorder'
import { ConfirmDeleteButton } from '@/components/commands/confirm-delete-button'
import { ListStates } from '@/components/commands/list-states'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { formatBytes, formatDateTime, formatDuration } from '@/lib/format'

interface RecordingsListProps {
  recordings: RecordingMeta[]
  /** A recording can only be broadcast while connected to a voice channel. */
  canPlay: boolean
  actionPending: boolean
  onPlay: (filename: string) => void
  onDelete: (filename: string) => void
}

/** Saved captures from the recorder status response, newest first. */
export function RecordingsList({
  recordings,
  canPlay,
  actionPending,
  onPlay,
  onDelete,
}: RecordingsListProps) {
  const [search, setSearch] = useState('')
  const [previewFilename, setPreviewFilename] = useState<string | null>(null)

  const sorted = useMemo(
    () => [...recordings].sort((a, b) => b.number - a.number),
    [recordings],
  )

  const totalBytes = useMemo(
    () => recordings.reduce((sum, item) => sum + (Number.isFinite(item.fileSize) ? item.fileSize : 0), 0),
    [recordings],
  )

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase()
    if (query === '') return sorted
    return sorted.filter((rec) => {
      const numStr = `#${rec.number}`
      return (
        rec.filename.toLowerCase().includes(query) ||
        rec.channel.toLowerCase().includes(query) ||
        rec.guild.toLowerCase().includes(query) ||
        numStr.includes(query)
      )
    })
  }, [sorted, search])

  const previewRecording = useMemo(
    () => (previewFilename ? sorted.find((item) => item.filename === previewFilename) ?? null : null),
    [sorted, previewFilename],
  )

  return (
    <ListStates
      isLoading={false}
      isEmpty={sorted.length === 0}
      emptyTitle="No recordings yet"
      emptyDescription="Start a recording above and finished captures will be listed here."
    >
      <div className="space-y-3">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 sm:max-w-xs">
            <SearchIcon
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search captures, channel, server…"
              aria-label="Search saved recordings"
              className="h-8 pr-7 pl-8 text-xs"
            />
            {search !== '' && (
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="Clear recording search"
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded-[3px] p-0.5 text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <XIcon aria-hidden="true" className="size-3.5" />
              </button>
            )}
          </div>

          <Badge variant="secondary" className="self-start font-mono text-xs sm:self-auto">
            <HardDriveIcon aria-hidden="true" className="size-3" />
            {sorted.length} {sorted.length === 1 ? 'capture' : 'captures'} ·{' '}
            {formatBytes(totalBytes)}
          </Badge>
        </div>

        {previewRecording && (
          <div className="space-y-2 rounded-[3px] border border-separator bg-secondary/40 p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="truncate font-heading text-xs font-semibold text-foreground">
                  Previewing #{previewRecording.number} · #{previewRecording.channel}
                </p>
                <p className="truncate font-mono text-xs text-muted-foreground">
                  {previewRecording.filename}
                </p>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={`Close preview for recording #${previewRecording.number}`}
                title="Close preview"
                onClick={() => setPreviewFilename(null)}
              >
                <XIcon aria-hidden="true" className="size-3.5" />
              </Button>
            </div>
            <audio
              key={previewRecording.filename}
              controls
              preload="metadata"
              src={`${downloadRecordingUrl(previewRecording.filename)}&inline=1`}
              className="h-8 w-full"
              aria-label={`Preview recording #${previewRecording.number}`}
            />
          </div>
        )}

        {filtered.length === 0 ? (
          <div className="flex flex-col items-start gap-2 rounded-[3px] border border-dashed border-separator bg-secondary/40 px-4 py-6 text-sm text-muted-foreground">
            <p>No recordings match &ldquo;{search.trim()}&rdquo;.</p>
            <Button type="button" size="xs" variant="outline" onClick={() => setSearch('')}>
              Clear search
            </Button>
          </div>
        ) : (
          <Table>
            <Table.ScrollContainer>
              <Table.Content aria-label="Saved recordings" selectionMode="none">
                <Table.Header>
                  <Table.Column isRowHeader>Recording</Table.Column>
                  <Table.Column className="hidden sm:table-cell">Server</Table.Column>
                  <Table.Column className="hidden md:table-cell">Recorded</Table.Column>
                  <Table.Column className="hidden text-end sm:table-cell">Duration</Table.Column>
                  <Table.Column className="hidden text-end sm:table-cell">Size</Table.Column>
                  <Table.Column className="w-36">
                    <span className="sr-only">Actions</span>
                  </Table.Column>
                </Table.Header>
                <Table.Body>
                  {filtered.map((recording) => {
                    const isPreviewing = previewFilename === recording.filename
                    return (
                      <Table.Row key={recording.filename} id={recording.filename}>
                        <Table.Cell className="max-w-36 sm:max-w-52">
                          <span className="block truncate font-heading font-bold">
                            #{recording.number} · #{recording.channel}
                          </span>
                          <span className="block truncate font-mono text-xs text-muted-foreground sm:hidden">
                            {formatDuration(recording.duration)} · {formatBytes(recording.fileSize)}
                          </span>
                          <span className="block truncate text-xs text-muted-foreground md:hidden">
                            {recording.guild} · {formatDateTime(recording.startedAt)}
                          </span>
                          <span className="block truncate font-mono text-xs text-muted-foreground">
                            {recording.filename}
                          </span>
                        </Table.Cell>
                        <Table.Cell className="hidden max-w-40 truncate font-medium text-muted-foreground sm:table-cell">
                          {recording.guild}
                        </Table.Cell>
                        <Table.Cell className="hidden whitespace-nowrap font-mono text-xs text-muted-foreground md:table-cell">
                          {formatDateTime(recording.startedAt)}
                        </Table.Cell>
                        <Table.Cell className="hidden whitespace-nowrap text-right font-mono text-xs font-bold text-foreground sm:table-cell">
                          {formatDuration(recording.duration)}
                        </Table.Cell>
                        <Table.Cell className="hidden whitespace-nowrap text-right font-mono text-xs text-muted-foreground sm:table-cell">
                          {formatBytes(recording.fileSize)}
                        </Table.Cell>
                        <Table.Cell>
                          <span className="flex items-center justify-end gap-1.5">
                            <Button
                              type="button"
                              variant={isPreviewing ? 'default' : 'outline'}
                              size="icon-sm"
                              aria-pressed={isPreviewing}
                              aria-label={
                                isPreviewing
                                  ? `Close preview for recording #${recording.number}`
                                  : `Preview recording #${recording.number} in browser`
                              }
                              title={isPreviewing ? 'Close preview' : 'Preview in browser'}
                              onClick={() =>
                                setPreviewFilename((current) =>
                                  current === recording.filename ? null : recording.filename,
                                )
                              }
                            >
                              {isPreviewing ? (
                                <XIcon aria-hidden="true" />
                              ) : (
                                <HeadphonesIcon aria-hidden="true" />
                              )}
                            </Button>
                            <Button
                              type="button"
                              variant="outline"
                              size="icon-sm"
                              aria-label={`Broadcast recording #${recording.number} to VC`}
                              title="Broadcast to VC"
                              disabled={!canPlay || actionPending}
                              onClick={() => onPlay(recording.filename)}
                            >
                              <RadioIcon aria-hidden="true" />
                            </Button>
                            <Button variant="outline" size="icon-sm" asChild>
                              <a
                                href={downloadRecordingUrl(recording.filename)}
                                download={recording.filename}
                                aria-label={`Download recording #${recording.number}`}
                                title="Download recording"
                              >
                                <DownloadIcon aria-hidden="true" />
                              </a>
                            </Button>
                            <ConfirmDeleteButton
                              itemLabel={`recording #${recording.number}`}
                              description="The audio file will be deleted permanently."
                              pending={actionPending}
                              onConfirm={() => {
                                if (previewFilename === recording.filename) {
                                  setPreviewFilename(null)
                                }
                                onDelete(recording.filename)
                              }}
                            />
                          </span>
                        </Table.Cell>
                      </Table.Row>
                    )
                  })}
                </Table.Body>
              </Table.Content>
            </Table.ScrollContainer>
          </Table>
        )}
      </div>
    </ListStates>
  )
}
