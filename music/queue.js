const DEFAULT_MAX_QUEUE_SIZE = parseInt(process.env.MUSIC_MAX_QUEUE_SIZE || '50', 10);
const DEFAULT_HISTORY_LIMIT = parseInt(process.env.MUSIC_HISTORY_LIMIT || '5', 10);

function compactTrack(track) {
    if (!track) return null;
    const info = track.info || {};
    return {
        encoded: track.encoded,
        info: {
            identifier: info.identifier || '',
            title: info.title || 'Unknown title',
            author: info.author || 'Unknown author',
            length: Number(info.length || 0),
            uri: info.uri || '',
            sourceName: info.sourceName || '',
            artworkUrl: info.artworkUrl || null,
            isStream: !!info.isStream,
        }
    };
}

class Queue {
    constructor(options = {}) {
        this.queues = new Map();
        this.client = options.client || null;
        this.maxQueueSize = options.maxQueueSize || DEFAULT_MAX_QUEUE_SIZE;
        this.historyLimit = options.historyLimit || DEFAULT_HISTORY_LIMIT;
    }

    get(guildId) {
        return this.queues.get(guildId);
    }

    create(guildId) {
        const manager = this;
        const queue = {
            songs: [],
            history: [],
            nowPlaying: null,
            volume: 100,
            filters: {},
            loop: 'none',
            autoplay: false,
            textChannelId: null,
            voiceChannelId: null,
            position: 0,
            lastUpdate: 0,
            paused: false,
            createdAt: Date.now(),
            updatedAt: Date.now(),
        };

        // Avoid holding a full Discord Channel object in RAM for hours.
        // Existing code can still use queue.textChannel = message.channel and queue.textChannel.send(...).
        Object.defineProperty(queue, 'textChannel', {
            enumerable: false,
            configurable: true,
            get() {
                if (!this.textChannelId || !manager.client?.channels?.cache) return null;
                return manager.client.channels.cache.get(this.textChannelId) || null;
            },
            set(channel) {
                this.textChannelId = typeof channel === 'string' ? channel : (channel?.id || null);
                this.updatedAt = Date.now();
            }
        });

        this.queues.set(guildId, queue);
        return queue;
    }

    delete(guildId) {
        this.queues.delete(guildId);
    }

    addSong(guildId, song) {
        const queue = this.get(guildId);
        if (!queue) return false;
        if (queue.songs.length >= this.maxQueueSize) return false;
        const compact = compactTrack(song);
        if (!compact || !compact.encoded) return false;
        queue.songs.push(compact);
        queue.updatedAt = Date.now();
        return true;
    }

    setNowPlaying(guildId, song) {
        const queue = this.get(guildId);
        if (!queue) return false;
        queue.nowPlaying = compactTrack(song);
        queue.position = 0;
        queue.lastUpdate = Date.now();
        queue.updatedAt = Date.now();
        return true;
    }

    addToHistory(guildId, song) {
        const queue = this.get(guildId);
        if (!queue || !song) return false;
        const compact = compactTrack(song);
        if (!compact || !compact.encoded) return false;
        queue.history.push(compact);
        if (queue.history.length > this.historyLimit) {
            queue.history.splice(0, queue.history.length - this.historyLimit);
        }
        queue.updatedAt = Date.now();
        return true;
    }

    getNext(guildId) {
        const queue = this.get(guildId);
        if (queue && queue.songs.length > 0) {
            queue.updatedAt = Date.now();
            return queue.songs.shift();
        }
        return null;
    }

    clear(guildId) {
        const queue = this.get(guildId);
        if (queue) {
            queue.songs = [];
            queue.updatedAt = Date.now();
        }
    }

    trim(guildId) {
        const queue = this.get(guildId);
        if (!queue) return;
        if (queue.songs.length > this.maxQueueSize) queue.songs.length = this.maxQueueSize;
        if (queue.history.length > this.historyLimit) queue.history.splice(0, queue.history.length - this.historyLimit);
        if (queue.nowPlaying) queue.nowPlaying = compactTrack(queue.nowPlaying);
        queue.songs = queue.songs.map(compactTrack).filter(t => t && t.encoded);
        queue.history = queue.history.map(compactTrack).filter(t => t && t.encoded);
    }

    trimAll() {
        for (const [guildId] of this.queues) this.trim(guildId);
    }

    getAll() {
        return this.queues;
    }

    async fillAutoplayQueue(client, guildId) {
        const queue = this.get(guildId);
        if (!queue || !queue.autoplay) return;

        if (queue.songs.length >= 5) return;

        const lastTrack = queue.songs.length > 0
            ? queue.songs[queue.songs.length - 1]
            : queue.nowPlaying || (queue.history.length > 0 ? queue.history[queue.history.length - 1] : null);

        if (!lastTrack) return;

        try {
            const author = lastTrack.info?.author || '';
            const searchIdentifier = `ytsearch:${author} mix`;
            const res = await client.lavalink.loadTracks(searchIdentifier);

            if (res.loadType === 'search' || res.loadType === 'track') {
                const tracks = res.loadType === 'search' ? res.data : [res.data];
                if (tracks && tracks.length > 0) {
                    const existingUris = new Set([
                        ...queue.history.map(t => t.info.uri),
                        ...queue.songs.map(t => t.info.uri),
                        queue.nowPlaying ? queue.nowPlaying.info.uri : null
                    ].filter(Boolean));
                    const existingTitles = new Set([
                        ...queue.history.map(t => String(t.info.title || '').toLowerCase()),
                        ...queue.songs.map(t => String(t.info.title || '').toLowerCase()),
                        queue.nowPlaying ? String(queue.nowPlaying.info.title || '').toLowerCase() : null
                    ].filter(Boolean));

                    const newTracks = tracks.filter(t =>
                        !existingUris.has(t.info?.uri) &&
                        !existingTitles.has(String(t.info?.title || '').toLowerCase())
                    );

                    newTracks.sort(() => Math.random() - 0.5);

                    for (const t of newTracks) {
                        if (queue.songs.length >= 5) break;
                        this.addSong(guildId, t);
                    }
                }
            }
        } catch (e) {
            console.error('[Autoplay Fetching Error]:', e.message || e);
        }
    }
}

Queue.compactTrack = compactTrack;
module.exports = Queue;
