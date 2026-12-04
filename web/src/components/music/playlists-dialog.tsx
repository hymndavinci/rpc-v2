import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ListMusicIcon, ListPlusIcon, LoaderCircleIcon } from 'lucide-react'
import { toast } from '@heroui/react'

import { ApiError } from '@/api/client'
import { friendlyErrorMessage } from '@/lib/errors'
import {
  fetchPlaylistNames,
  musicAction,
  musicKeys,
} from '@/api/music'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Skeleton } from '@/components/ui/skeleton'
import { MusicEmptyState } from './music-empty-state'

interface PlaylistsDialogProps {
  activeGuildId: string | null
  activeAccount: number | null
}

export function PlaylistsDialog({ activeGuildId, activeAccount }: PlaylistsDialogProps) {
  const [open, setOpen] = useState(false)
  const queryClient = useQueryClient()

  const playlists = useQuery({
    queryKey: musicKeys.playlists(activeAccount),
    queryFn: fetchPlaylistNames,
    enabled: open,
  })

  const load = useMutation({
    mutationFn: (name: string) =>
      musicAction<{ added?: number }>('playlist/load', { guildId: activeGuildId, name }),
    onMutate: () => ({ targetAccount: activeAccount }),
    onSuccess: (result, _vars, context) => {
      const targetAccount = context?.targetAccount ?? activeAccount
      toast.success(`Loaded ${result.added ?? 0} tracks from playlist`)
      void queryClient.invalidateQueries({ queryKey: musicKeys.status(targetAccount) })
      setOpen(false)
    },
  })

  const loadError =
    load.error instanceof ApiError ? load.error.message : 'Could not load the playlist.'

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" aria-haspopup="dialog">
          <ListPlusIcon aria-hidden="true" />
          Load playlist
        </Button>
      </DialogTrigger>
      <DialogContent className="flex max-h-[85vh] flex-col sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Load a saved playlist</DialogTitle>
          <DialogDescription>
            {activeGuildId
              ? 'Tracks are appended to the current queue.'
              : 'Join a voice channel first — loading needs an active session.'}
          </DialogDescription>
        </DialogHeader>

        <div className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto pr-1 pb-1">
          {playlists.isPending && (
            <div className="flex flex-col gap-2 py-1" role="status" aria-label="Loading playlists">
              {[0, 1, 2].map((index) => (
                <Skeleton key={index} className="h-9 w-full" />
              ))}
            </div>
          )}

          {playlists.isError && (
            <Alert variant="destructive" role="alert">
              <AlertTitle>Could not load playlists</AlertTitle>
              <AlertDescription>{friendlyErrorMessage(playlists.error, 'Could not load playlists.')}</AlertDescription>
              <Button variant="outline" size="sm" className="mt-2 self-start" onClick={() => void playlists.refetch()}>
                Retry
              </Button>
            </Alert>
          )}

          {playlists.data && playlists.data.length === 0 && (
            <MusicEmptyState
              icon={ListPlusIcon}
              title="No saved playlists"
              description="Save favorites with !fav in Discord and they will show up here."
            />
          )}

          {load.isError && (
            <Alert variant="destructive" role="alert">
              <AlertTitle>Load failed</AlertTitle>
              <AlertDescription>{loadError}</AlertDescription>
            </Alert>
          )}

          {playlists.data !== undefined && playlists.data.length > 0 && (
            <ul className="flex flex-col gap-2">
              {playlists.data.map((name, idx) => (
                <li
                  key={name}
                  className="flex items-center gap-2.5 rounded-[3px] border border-separator bg-secondary/40 px-2.5 py-2"
                >
                  <span
                    aria-hidden="true"
                    className="flex size-7 shrink-0 items-center justify-center rounded-[3px] bg-secondary"
                  >
                    <ListMusicIcon className="size-3.5 text-muted-foreground" />
                  </span>
                  <span className="w-5 shrink-0 font-mono text-xs font-medium text-muted-foreground tabular-nums">
                    {String(idx + 1).padStart(2, '0')}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold text-foreground" title={name}>
                    {name}
                  </span>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={!activeGuildId || load.isPending}
                    onClick={() => load.mutate(name)}
                    aria-label={`Load playlist ${name}`}
                  >
                    {load.isPending && load.variables === name && (
                      <LoaderCircleIcon aria-hidden="true" className="animate-spin" />
                    )}
                    Load
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </DialogContent>
    </Dialog>
  )
}
