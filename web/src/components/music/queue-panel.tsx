import { HistoryIcon, ListMusicIcon } from 'lucide-react'

import { FALLBACK_COVER, type TrackInfo } from '@/api/music'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { formatMs } from './format'
import { MusicEmptyState } from './music-empty-state'

interface QueuePanelProps {
  queue: TrackInfo[]
  history: TrackInfo[] | null
}

function isExternalHttpUrl(value: string | null): value is string {
  return typeof value === 'string' && /^https?:\/\//i.test(value)
}

export function QueuePanel({ queue, history }: QueuePanelProps) {
  const queueTotalMs = queue.reduce((sum, track) => sum + (track.duration ?? 0), 0)

  return (
    <Card>
      <CardHeader>
        <CardTitle>Up next</CardTitle>
        <CardDescription>
          {queue.length === 0
            ? 'Live queue for the active voice session.'
            : `${queue.length} track${queue.length === 1 ? '' : 's'} · ${formatMs(queueTotalMs)} total`}
        </CardDescription>
      </CardHeader>
      <CardContent>
        {history === null ? (
          <TrackList
            tracks={queue}
            highlightFirst
            emptyTitle="Queue is empty"
            emptyHint="Play something and it will show up here."
          />
        ) : (
          <Tabs defaultValue="queue">
            <TabsList className="w-full sm:w-auto">
              <TabsTrigger value="queue">
                <ListMusicIcon aria-hidden="true" />
                Queue
                <Badge variant="secondary" aria-hidden="true">
                  {queue.length}
                </Badge>
              </TabsTrigger>
              <TabsTrigger value="history">
                <HistoryIcon aria-hidden="true" />
                History
                <Badge variant="secondary" aria-hidden="true">
                  {history.length}
                </Badge>
              </TabsTrigger>
            </TabsList>

            <TabsContent value="queue" className="mt-3">
              <TrackList
                tracks={queue}
                highlightFirst
                emptyTitle="Queue is empty"
                emptyHint="Play something and it will show up here."
              />
            </TabsContent>

            <TabsContent value="history" className="mt-3">
              <TrackList
                tracks={history}
                highlightFirst={false}
                emptyTitle="No history yet"
                emptyHint="Recently played tracks will appear here once the server reports them."
              />
            </TabsContent>
          </Tabs>
        )}
      </CardContent>
    </Card>
  )
}

function TrackList({
  tracks,
  highlightFirst,
  emptyTitle,
  emptyHint,
}: {
  tracks: TrackInfo[]
  highlightFirst: boolean
  emptyTitle: string
  emptyHint: string
}) {
  if (tracks.length === 0) {
    return <MusicEmptyState icon={ListMusicIcon} title={emptyTitle} description={emptyHint} />
  }

  return (
    <ol className="flex max-h-80 flex-col gap-0.5 overflow-y-auto pr-1" aria-label="Track list">
      {tracks.map((track, index) => (
        <TrackRow
          key={`${index}-${track.uri ?? track.title}`}
          track={track}
          position={index + 1}
          isNext={highlightFirst && index === 0}
        />
      ))}
    </ol>
  )
}

function TrackRow({
  track,
  position,
  isNext,
}: {
  track: TrackInfo
  position: number
  isNext: boolean
}) {
  return (
    <li
      className={
        isNext
          ? 'flex items-center gap-2.5 rounded-md bg-accent-soft/50 px-1.5 py-1.5'
          : 'flex items-center gap-2.5 rounded-md px-1.5 py-1.5 hover:bg-default/60'
      }
    >
      <span className="w-5 shrink-0 text-right font-mono text-xs text-muted-foreground tabular-nums">
        {position}
      </span>
      <img
        src={track.cover ?? FALLBACK_COVER}
        alt=""
        loading="lazy"
        className="size-8 shrink-0 rounded object-cover ring-1 ring-foreground/10"
        onError={(event) => {
          const image = event.currentTarget
          if (!image.dataset.fallback) {
            image.dataset.fallback = 'true'
            image.src = FALLBACK_COVER
          }
        }}
      />
      <div className="min-w-0 flex-1">
        {isExternalHttpUrl(track.uri) ? (
          <a
            href={track.uri}
            target="_blank"
            rel="noopener noreferrer"
            className="block truncate text-sm hover:underline"
            title={track.title}
          >
            {track.title}
          </a>
        ) : (
          <p className="truncate text-sm" title={track.title}>
            {track.title}
          </p>
        )}
        <p className="truncate text-xs text-muted-foreground">
          {track.requester ? `${track.author} · requested by ${track.requester}` : track.author}
        </p>
      </div>
      {track.duration !== null && (
        <span className="shrink-0 font-mono text-xs text-muted-foreground tabular-nums">
          {formatMs(track.duration)}
        </span>
      )}
    </li>
  )
}
