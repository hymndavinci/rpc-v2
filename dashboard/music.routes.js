module.exports = (app, ctx = {}) => {
    // --- MUSIC Routes ---

    app.get('/music', (req, res) => {
        if (!req.client.user) return res.send('Bot loading...');
        res.render('music', { user: req.client.user, page: 'music' });
    });

    // Guard: semua /api/music/* butuh Lavalink aktif
    app.use('/api/music', (req, res, next) => {
        if (!req.client.lavalink) {
            return res.json({ success: false, message: 'Lavalink tidak dikonfigurasi. Cek LAVALINK_* di .env' });
        }
        next();
    });

    app.get('/api/music/status', (req, res) => {
        const queues = req.client.queueManager ? req.client.queueManager.getAll() : new Map();

        const getCover = (info) => {
            if (info.sourceName === 'youtube' || info.uri.includes('youtube')) {
                return `https://img.youtube.com/vi/${info.identifier}/maxresdefault.jpg`;
            } else if (info.artworkUrl) {
                return info.artworkUrl;
            }
            return 'https://i.imgur.com/2ce2t5e.png';
        };

        let musicData = {
            connected: !!req.client.lavalink,
            isPlaying: false,
            guildName: 'No Guild',
            guildIcon: null,
            channelName: '',
            nowPlaying: null,
            position: 0,
            duration: 0,
            volume: 100,
            loop: 'none',
            autoplay: false,
            queue: [],
            queueCount: 0
        };

        // Get first active queue
        for (const [guildId, queue] of queues) {
            if (queue.nowPlaying) {
                const guild = req.client.guilds.cache.get(guildId);
                const voiceState = req.client.lavalinkVoiceStates ? req.client.lavalinkVoiceStates[guildId] : null; // Custom voiceStates storage
                // OR check req.client.guilds.cache.get(guildId).me.voice.channel

                musicData.activeGuildId = guildId;
                musicData.isPlaying = true;
                musicData.guildName = guild ? guild.name : `Guild ${guildId}`;
                musicData.guildIcon = guild ? guild.iconURL({ dynamic: true, size: 128 }) : null;
                musicData.volume = queue.volume !== undefined ? queue.volume : 100;
                musicData.loop = queue.loop || 'none';
                musicData.autoplay = queue.autoplay || false;
        musicData.isMuted = req.client._muteState && req.client._muteState[guildId] ? true : false;
        musicData.isDeafened = req.client._deafState && req.client._deafState[guildId] ? true : false;

                // Try to find channel name
                // queue doesn't store channelId? Lavalink might. 
                // We'll leave channelName generic or try to find where bot is
                if (guild && guild.me && guild.me.voice && guild.me.voice.channel) {
                    musicData.channelName = guild.me.voice.channel.name;
                }

                const info = queue.nowPlaying.info;
                let cover = 'https://i.imgur.com/2ce2t5e.png'; // Fallback

                if (info.sourceName === 'youtube' || info.uri.includes('youtube')) {
                    cover = `https://img.youtube.com/vi/${info.identifier}/maxresdefault.jpg`;
                } else if (info.artworkUrl) {
                    cover = info.artworkUrl;
                }

                musicData.nowPlaying = {
                    title: info.title,
                    author: info.author,
                    cover: cover,
                    url: info.uri
                };

                musicData.duration = info.length;
                musicData.position = queue.position || 0;

                // Adjust position estimate
                if (queue.lastUpdate && !queue.paused) {
                    const diff = Date.now() - queue.lastUpdate;
                    musicData.position += diff;
                    if (musicData.position > musicData.duration) musicData.position = musicData.duration;
                }

                musicData.queue = queue.songs.map(song => ({
                    title: song.info.title,
                    author: song.info.author,
                    uri: song.info.uri,
                    cover: getCover(song.info)
                }));
                musicData.queueCount = queue.songs.length;
                break;
            }
        }

        if (!musicData.isPlaying) {
            for (const [id, guild] of req.client.guilds.cache) {
                if (guild.me && guild.me.voice && guild.me.voice.channelId) {
                    musicData.activeGuildId = id;
                    musicData.isConnectedToVoice = true;
                    musicData.guildName = guild.name;
                    musicData.guildIcon = guild.iconURL ? guild.iconURL({ dynamic: true, size: 128 }) : null;
                    if (guild.me.voice.channel) musicData.channelName = guild.me.voice.channel.name;
                    break;
                }
            }
        }

        res.json(musicData);
    });

    app.post('/api/music/stop', async (req, res) => {
        try {
            const queues = req.client.queueManager ? req.client.queueManager.getAll() : new Map();
            let stopped = false;

            for (const [guildId, queue] of queues) {
                if (queue.nowPlaying) {
                    if (req.client.lavalink) {
                        await req.client.lavalink.destroyPlayer(guildId);
                    }
                    req.client.queueManager.delete(guildId);

                    // Try to disconnect from voice
                    const { getVoiceConnection } = require('@discordjs/voice');
                    const connection = getVoiceConnection(guildId);
                    if (connection) {
                        connection.destroy();
                    }

                    stopped = true;
                }
            }

            if (stopped) {
                res.json({ success: true, message: 'Music stopped' });
            } else {
                res.json({ success: false, message: 'No music is playing' });
            }
        } catch (error) {
            console.error('Error stopping music:', error);
            res.json({ success: false, message: error.message });
        }
    });

    app.post('/api/music/skip', async (req, res) => {
        try {
            const queues = req.client.queueManager ? req.client.queueManager.getAll() : new Map();
            for (const [guildId, queue] of queues) {
                if (queue.nowPlaying) {
                    if (queue.autoplay && queue.songs.length < 5) await req.client.queueManager.fillAutoplayQueue(req.client, guildId);
                    const nextSong = req.client.queueManager.getNext(guildId);

                    if (!nextSong) {
                        if (req.client.lavalink) await req.client.lavalink.destroyPlayer(guildId);
                        req.client.queueManager.delete(guildId);
                    } else {
                        // Pakai addToHistory supaya HISTORY_LIMIT tetap terjaga
                        req.client.queueManager.addToHistory(guildId, queue.nowPlaying);
                        queue.nowPlaying = nextSong;
                        queue.position = 0;
                        queue.lastUpdate = Date.now();
                        const voiceState = req.client.lavalinkVoiceStates ? req.client.lavalinkVoiceStates[guildId] : null;
                        if (!voiceState || !voiceState.token || !voiceState.sessionId || !voiceState.endpoint) {
                            return res.json({ success: false, message: 'Voice state not ready, try again' });
                        }
                        await req.client.lavalink.updatePlayer(guildId, nextSong, voiceState);
                    }
                    return res.json({ success: true });
                }
            }
            res.json({ success: false, message: 'No music playing' });
        } catch (e) { console.error(e); res.json({ success: false }); }
    });

    app.post('/api/music/previous', async (req, res) => {
        try {
            const queues = req.client.queueManager ? req.client.queueManager.getAll() : new Map();
            for (const [guildId, queue] of queues) {
                if (queue.nowPlaying && queue.history.length > 0) {
                    const prev = queue.history.pop();
                    queue.songs.unshift(queue.nowPlaying);
                    queue.nowPlaying = prev;
                    queue.position = 0;
                    queue.lastUpdate = Date.now();
                    const voiceState = req.client.lavalinkVoiceStates ? req.client.lavalinkVoiceStates[guildId] : null;
                    if (!voiceState || !voiceState.token || !voiceState.sessionId || !voiceState.endpoint) {
                        return res.json({ success: false, message: 'Voice state not ready, try again' });
                    }
                    await req.client.lavalink.updatePlayer(guildId, prev, voiceState);
                    return res.json({ success: true });
                }
            }
            res.json({ success: false, message: 'No previous song' });
        } catch (e) { console.error(e); res.json({ success: false }); }
    });

    app.post('/api/music/volume', async (req, res) => {
        const { guildId, volume } = req.body;
        try {
            const queue = req.client.queueManager ? req.client.queueManager.get(guildId) : null;
            if (queue && req.client.lavalink) {
                const vol = parseInt(volume);
                if (!isNaN(vol) && vol >= 0 && vol <= 500) {
                    queue.volume = vol;
                    await req.client.lavalink.updatePlayerProperties(guildId, { volume: vol });
                    return res.json({ success: true, volume: vol });
                }
            }
            res.json({ success: false, message: 'No active player or invalid volume' });
        } catch (e) {
            console.error(e);
            res.status(500).json({ success: false, error: e.message });
        }
    });

    app.post('/api/music/loop', async (req, res) => {
        const { guildId } = req.body;
        try {
            const queue = req.client.queueManager ? req.client.queueManager.get(guildId) : null;
            if (queue && req.client.lavalink) {
                if (queue.loop === 'none') queue.loop = 'track';
                else if (queue.loop === 'track') queue.loop = 'queue';
                else if (queue.loop === 'queue') queue.loop = 'none';
                return res.json({ success: true, loop: queue.loop });
            }
            res.json({ success: false, message: 'No active player' });
        } catch (e) {
            console.error(e);
            res.status(500).json({ success: false, error: e.message });
        }
    });

    app.post('/api/music/autoplay', async (req, res) => {
        const { guildId } = req.body;
        try {
            const queue = req.client.queueManager ? req.client.queueManager.get(guildId) : null;
            if (queue && req.client.lavalink) {
                queue.autoplay = !queue.autoplay;
                if (queue.autoplay) {
                    await req.client.queueManager.fillAutoplayQueue(req.client, guildId);
                }
                return res.json({ success: true, autoplay: queue.autoplay });
            }
            res.json({ success: false, message: 'No active player' });
        } catch (e) {
            console.error(e);
            res.status(500).json({ success: false, error: e.message });
        }
    });

    app.post('/api/music/seek', async (req, res) => {
        const { guildId, amount } = req.body;
        try {
            const queue = req.client.queueManager ? req.client.queueManager.get(guildId) : null;
            if (queue && req.client.lavalink && queue.nowPlaying) {
                // Hitung posisi aktual dengan accountin elapsed sejak lastUpdate terakhir
                const elapsed = queue.lastUpdate ? Date.now() - queue.lastUpdate : 0;
                const currentPosition = Math.min(
                    (queue.position || 0) + (queue.paused ? 0 : elapsed),
                    queue.nowPlaying.info.length
                );
                let newPosition = currentPosition + amount;

                if (newPosition < 0) newPosition = 0;
                if (newPosition > queue.nowPlaying.info.length) {
                    newPosition = queue.nowPlaying.info.length - 1000;
                    if (newPosition < 0) newPosition = 0;
                }

                await req.client.lavalink.updatePlayerProperties(guildId, { position: newPosition });
                queue.position = newPosition;
                queue.lastUpdate = Date.now();
                return res.json({ success: true, position: newPosition });
            }
            res.json({ success: false, message: 'No active player' });
        } catch (e) {
            console.error(e);
            res.status(500).json({ success: false, error: e.message });
        }
    });

    // fs and path already required at the top

    app.get('/api/music/playlists', (req, res) => {
        try {
            const pltPath = path.join(__dirname, '../data/playlists.json');
            if (fs.existsSync(pltPath)) {
                const data = JSON.parse(fs.readFileSync(pltPath, 'utf8'));
                res.json({ success: true, playlists: Object.keys(data) });
            } else {
                res.json({ success: true, playlists: [] });
            }
        } catch (e) {
            res.json({ success: false, error: e.message });
        }
    });

    app.post('/api/music/playlist/load', async (req, res) => {
        const { guildId, name } = req.body;
        try {
            const pltPath = path.join(__dirname, '../data/playlists.json');
            if (!fs.existsSync(pltPath)) return res.json({ success: false, message: 'No playlists found' });

            const data = JSON.parse(fs.readFileSync(pltPath, 'utf8'));
            const playlist = data[name];
            if (!playlist || playlist.length === 0) return res.json({ success: false, message: 'Playlist not found or empty' });

            const voiceState = req.client.lavalinkVoiceStates ? req.client.lavalinkVoiceStates[guildId] : null;
            if (!voiceState || !voiceState.token) {
                return res.json({ success: false, message: 'Bot not connected to voice in this server' });
            }

            let queue = req.client.queueManager ? req.client.queueManager.get(guildId) : null;
            if (!queue) {
                queue = req.client.queueManager.create(guildId);
            }

            let added = 0;
            for (const song of playlist) {
                try {
                    const lRes = await req.client.lavalink.loadTracks(song.uri);
                    let trackToLoad;

                    if (lRes.loadType === 'track') trackToLoad = lRes.data;
                    else if (lRes.loadType === 'playlist') trackToLoad = lRes.data.tracks[0];
                    else if (lRes.loadType === 'search') trackToLoad = lRes.data[0];

                    if (trackToLoad) {
                        req.client.queueManager.addSong(guildId, trackToLoad);
                        added++;
                    }
                } catch (e) {
                    console.error('Error loading fav track:', e);
                }
            }

            if (added > 0 && !queue.nowPlaying && req.client.queueManager) {
                const nextSong = req.client.queueManager.getNext(guildId);
                if (nextSong) {
                    queue.nowPlaying = nextSong;
                    await req.client.lavalink.updatePlayer(guildId, nextSong, voiceState, {
                        volume: queue.volume,
                        filters: queue.filters
                    });
                }
            }

            if (queue && queue.autoplay && queue.songs.length < 5) {
                await req.client.queueManager.fillAutoplayQueue(req.client, guildId);
            }

            res.json({ success: true, added });
        } catch (e) {
            console.error('Playlist load API error:', e);
            res.json({ success: false, message: e.message });
        }
    });




    app.get('/api/discord/guilds', (req, res) => {
        try {
            const guilds = req.client.guilds.cache.map(g => ({ id: g.id, name: g.name, icon: g.iconURL() }));
            res.json(guilds);
        } catch (e) { res.json([]); }
    });

    app.get('/api/discord/channels/:guildId', (req, res) => {
        try {
            const guild = req.client.guilds.cache.get(req.params.guildId);
            if (!guild) return res.json([]);
            const channels = guild.channels.cache
                .filter(c => c.type === 'GUILD_VOICE' || c.type === 'GUILD_STAGE_VOICE')
                .map(c => ({ id: c.id, name: c.name }));
            res.json(channels);
        } catch (e) { res.json([]); }
    });

    app.post('/api/music/join', async (req, res) => {
        const { guildId, channelId } = req.body;
        try {
            const gid = guildId != null ? String(guildId) : '';
            const cid = channelId != null ? String(channelId) : '';
            if (!gid || !cid) {
                return res.status(400).json({ success: false, message: 'Server dan channel wajib dipilih' });
            }
            const guild = req.client.guilds.cache.get(gid);
            if (!guild) {
                return res.status(404).json({ success: false, message: 'Bot tidak ada di server itu' });
            }

            const payload = {
                op: 4,
                d: {
                    guild_id: gid,
                    channel_id: cid,
                    self_mute: false,
                    self_deaf: false,
                },
            };

            if (req.client.ws && req.client.ws.shards && req.client.ws.shards.size > 0) {
                const sid = guild.shardId != null ? guild.shardId : 0;
                let shard = req.client.ws.shards.get(sid);
                if (!shard && req.client.ws.shards.size > 0) shard = req.client.ws.shards.first();
                if (!shard) {
                    return res.status(500).json({ success: false, message: 'WebSocket shard tidak tersedia' });
                }
                shard.send(payload);
            } else if (typeof req.client.ws.broadcast === 'function') {
                req.client.ws.broadcast(payload);
            } else {
                req.client.ws.send(payload);
            }

            res.json({ success: true });
        } catch (e) {
            console.error(e);
            res.status(500).json({ success: false, message: e.message || 'Gagal join voice' });
        }
    });

    app.post('/api/music/leave', async (req, res) => {
        const { guildId } = req.body;
        try {
            const gid = guildId != null ? String(guildId) : '';
            if (gid) {
                req.client.queueManager.delete(gid);
                if (req.client.lavalink) await req.client.lavalink.destroyPlayer(gid);
            }

            const payload = {
                op: 4,
                d: { guild_id: gid, channel_id: null, self_mute: false, self_deaf: false },
            };

            if (gid) {
                const guild = req.client.guilds.cache.get(gid);
                if (req.client.ws && req.client.ws.shards && req.client.ws.shards.size > 0) {
                    const sid = guild && guild.shardId != null ? guild.shardId : 0;
                    let shard = req.client.ws.shards.get(sid);
                    if (!shard && req.client.ws.shards.size > 0) shard = req.client.ws.shards.first();
                    if (shard) shard.send(payload);
                } else if (typeof req.client.ws.broadcast === 'function') {
                    req.client.ws.broadcast(payload);
                } else {
                    req.client.ws.send(payload);
                }
            }

            res.json({ success: true });
        } catch (e) {
            console.error(e);
            res.status(500).json({ success: false, message: e.message || 'Gagal leave' });
        }
    });


    app.post('/api/music/mute', async (req, res) => {
        const { guildId } = req.body;
        try {
            const gid = guildId != null ? String(guildId) : '';
            if (!gid) return res.status(400).json({ success: false, message: 'guildId required' });

            const guild = req.client.guilds.cache.get(gid);
            if (!guild) return res.status(404).json({ success: false, message: 'Guild not found' });

            // Toggle self_mute state
            if (!req.client._muteState) req.client._muteState = {};
            req.client._muteState[gid] = !req.client._muteState[gid];
            const isMuted = req.client._muteState[gid];

            // Get current voice channel from voiceStates
            const vs = req.client.lavalinkVoiceStates && req.client.lavalinkVoiceStates[gid];
            const channelId = vs && vs.channelId ? vs.channelId : null;

            const payload = {
                op: 4,
                d: {
                    guild_id: gid,
                    channel_id: channelId,
                    self_mute: isMuted,
                    self_deaf: false,
                },
            };

            if (req.client.ws && req.client.ws.shards && req.client.ws.shards.size > 0) {
                const sid = guild.shardId != null ? guild.shardId : 0;
                let shard = req.client.ws.shards.get(sid);
                if (!shard) shard = req.client.ws.shards.first();
                if (shard) shard.send(payload);
            } else if (typeof req.client.ws.broadcast === 'function') {
                req.client.ws.broadcast(payload);
            } else {
                req.client.ws.send(payload);
            }

            res.json({ success: true, muted: isMuted });
        } catch (e) {
            console.error(e);
            res.status(500).json({ success: false, message: e.message });
        }
    });


    app.post('/api/music/deaf', async (req, res) => {
        const { guildId } = req.body;
        try {
            const gid = guildId != null ? String(guildId) : '';
            if (!gid) return res.status(400).json({ success: false, message: 'guildId required' });

            const guild = req.client.guilds.cache.get(gid);
            if (!guild) return res.status(404).json({ success: false, message: 'Guild not found' });

            if (!req.client._deafState) req.client._deafState = {};
            req.client._deafState[gid] = !req.client._deafState[gid];
            const isDeafened = req.client._deafState[gid];

            const vs = req.client.lavalinkVoiceStates && req.client.lavalinkVoiceStates[gid];
            const channelId = vs && vs.channelId ? vs.channelId : null;

            const payload = {
                op: 4,
                d: {
                    guild_id: gid,
                    channel_id: channelId,
                    self_mute: req.client._muteState && req.client._muteState[gid] ? true : false,
                    self_deaf: isDeafened,
                },
            };

            if (req.client.ws && req.client.ws.shards && req.client.ws.shards.size > 0) {
                const sid = guild.shardId != null ? guild.shardId : 0;
                let shard = req.client.ws.shards.get(sid);
                if (!shard) shard = req.client.ws.shards.first();
                if (shard) shard.send(payload);
            } else if (typeof req.client.ws.broadcast === 'function') {
                req.client.ws.broadcast(payload);
            } else {
                req.client.ws.send(payload);
            }

            res.json({ success: true, deafened: isDeafened });
        } catch (e) {
            console.error(e);
            res.status(500).json({ success: false, message: e.message });
        }
    });

    app.post('/api/music/play', async (req, res) => {
        const { guildId, query } = req.body;
        if (!guildId || !query) return res.json({ success: false, message: 'Missing args' });

        try {
            const { playLogic } = require('../commands/play');
            const result = await playLogic(req.client, guildId, query); // Use req.client (per-session account)
            res.json(result);
        } catch (e) { console.error(e); res.json({ success: false, message: e.message }); }
    });

};
