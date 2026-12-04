const fs = require('fs');
const path = require('path');
const voiceOwnership = require('../utils/voiceOwnership');

function resolveChannelName(guild, channelId) {
    const cid = channelId != null ? String(channelId) : '';
    if (guild && cid) {
        const ch = guild.channels?.cache?.get(cid);
        if (ch && ch.name) return ch.name;
    }
    if (guild?.me?.voice?.channel?.name) {
        const meCid = guild.me.voice.channelId != null ? String(guild.me.voice.channelId) : '';
        if (!cid || !meCid || meCid === cid) {
            return guild.me.voice.channel.name;
        }
    }
    return '';
}

async function stopConflictingModulesSameGuild(client, guildId) {
    const gid = String(guildId);
    const accNum = client.accountIndex || client._accountIndex || 1;

    try {
        const { manager: streamBadgeManager } = require('../streaming/manager');
        const st = streamBadgeManager.getStatus(accNum, client);
        if (st && st.isRunning && String(st.guildId) === gid) {
            await streamBadgeManager.stop(accNum, { silent: true }).catch(() => {});
        }
    } catch {}

    try {
        const recService = require('../commands/recService');
        const session = typeof recService.getSession === 'function' ? recService.getSession(client, gid) : null;
        if (session && typeof recService.stopRecordingDirect === 'function') {
            await recService.stopRecordingDirect(client, gid).catch(() => {});
        }
        if (typeof recService.stopPlaybackDirect === 'function') {
            recService.stopPlaybackDirect(client, gid);
        }
    } catch {}

    try {
        const { getVoiceConnection } = require('@discordjs/voice');
        if (typeof getVoiceConnection === 'function') {
            const group = client?.user?.id;
            const conn = (group ? getVoiceConnection(gid, group) : null) || getVoiceConnection(gid);
            if (conn && typeof conn.destroy === 'function') {
                conn.destroy();
            }
        }
    } catch {}

    if (client.ttsMap && typeof client.ttsMap.delete === 'function') {
        client.ttsMap.delete(gid);
    }
}

module.exports = (app, _ctx = {}) => {
    // --- MUSIC Routes ---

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
            const uri = String(info?.uri || '');
            if (info?.sourceName === 'youtube' || uri.includes('youtube')) {
                return `https://img.youtube.com/vi/${info.identifier}/maxresdefault.jpg`;
            } else if (info?.artworkUrl) {
                return info.artworkUrl;
            }
            return 'https://i.imgur.com/2ce2t5e.png';
        };

        let musicData = {
            connected: !!req.client.lavalink,
            isConnectedToVoice: false,
            isPlaying: false,
            paused: false,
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

        // Get first active queue that is backed by an active Music voice session
        for (const [guildId, queue] of Array.from(queues.entries())) {
            if (queue && queue.nowPlaying) {
                const owner = voiceOwnership.getOwner(req.client, guildId);
                const voiceState = req.client.lavalinkVoiceStates ? req.client.lavalinkVoiceStates[guildId] : null;
                const hasVoiceChannel = Boolean(voiceState && voiceState.channelId);
                const isMusicOwned = owner === 'music';
                const ownedByOther = Boolean(owner && owner !== 'music');

                if (ownedByOther || (!isMusicOwned && !hasVoiceChannel)) {
                    // Stale/ghost queue without active Music voice ownership/session — clear instead of reporting ghost Playing
                    if (req.client.queueManager) {
                        req.client.queueManager.delete(guildId);
                    }
                    if (req.client.lavalink && typeof req.client.lavalink.destroyPlayer === 'function') {
                        req.client.lavalink.destroyPlayer(guildId).catch(() => {});
                    }
                    continue;
                }

                const guild = req.client.guilds?.cache?.get(guildId);
                const channelId = voiceState?.channelId || voiceOwnership.getEntry(req.client, guildId)?.channelId || null;

                musicData.activeGuildId = guildId;
                musicData.isConnectedToVoice = true;
                musicData.paused = Boolean(queue.paused);
                musicData.isPlaying = !queue.paused;
                musicData.guildName = guild ? guild.name : `Guild ${guildId}`;
                musicData.guildIcon = guild && typeof guild.iconURL === 'function' ? guild.iconURL({ dynamic: true, size: 128 }) : null;
                musicData.volume = queue.volume !== undefined ? queue.volume : 100;
                musicData.loop = queue.loop || 'none';
                musicData.autoplay = queue.autoplay || false;
                musicData.isMuted = Boolean(req.client._muteState?.[guildId]);
                musicData.isDeafened = Boolean(req.client._deafState?.[guildId]);
                musicData.channelName = resolveChannelName(guild, channelId);

                const info = queue.nowPlaying.info || {};
                const cover = getCover(info);

                musicData.nowPlaying = {
                    title: info.title,
                    author: info.author,
                    cover: cover,
                    url: info.uri || ''
                };

                musicData.duration = info.length || 0;
                musicData.position = queue.position || 0;

                // Adjust position estimate
                if (queue.lastUpdate && !queue.paused) {
                    const diff = Date.now() - queue.lastUpdate;
                    musicData.position += diff;
                    if (musicData.position > musicData.duration) musicData.position = musicData.duration;
                }

                const songs = Array.isArray(queue.songs) ? queue.songs : [];
                musicData.queue = songs.map(song => ({
                    title: song?.info?.title || '',
                    author: song?.info?.author || '',
                    uri: song?.info?.uri || '',
                    cover: getCover(song?.info)
                }));
                musicData.queueCount = songs.length;
                break;
            }
        }

        // Connected idle: ONLY report guilds explicitly owned by 'music' (never scan guild.me.voice)
        if (!musicData.nowPlaying) {
            const ownedGuilds = voiceOwnership.getOwnedGuilds(req.client, 'music');
            for (const entry of ownedGuilds) {
                const id = entry.guildId;
                const vs = req.client.lavalinkVoiceStates?.[id];
                const channelId = vs?.channelId || entry.channelId || null;
                if (!channelId) continue;

                const guild = req.client.guilds?.cache?.get(id);
                musicData.activeGuildId = id;
                musicData.isConnectedToVoice = true;
                musicData.guildName = guild ? guild.name : `Guild ${id}`;
                musicData.guildIcon = guild && typeof guild.iconURL === 'function' ? guild.iconURL({ dynamic: true, size: 128 }) : null;
                musicData.channelName = resolveChannelName(guild, channelId);
                musicData.isMuted = Boolean(req.client._muteState?.[id]);
                musicData.isDeafened = Boolean(req.client._deafState?.[id]);
                break;
            }
        }

        res.json(musicData);
    });

    app.post('/api/music/stop', async (req, res) => {
        try {
            const { guildId } = req.body || {};
            const queues = req.client.queueManager ? req.client.queueManager.getAll() : new Map();
            let stopped = false;

            let targetGuildIds;
            if (guildId) {
                targetGuildIds = [String(guildId)];
            } else {
                const idSet = new Set(queues.keys());
                for (const entry of voiceOwnership.getOwnedGuilds(req.client, 'music')) {
                    idSet.add(entry.guildId);
                }
                if (req.client.lavalinkVoiceStates) {
                    for (const [gId, vs] of Object.entries(req.client.lavalinkVoiceStates)) {
                        if (vs && vs.channelId) {
                            const owner = voiceOwnership.getOwner(req.client, gId);
                            if (!owner || owner === 'music') idSet.add(gId);
                        }
                    }
                }
                targetGuildIds = Array.from(idSet);
            }

            for (const gId of targetGuildIds) {
                const queue = queues.get(gId);
                const owner = voiceOwnership.getOwner(req.client, gId);
                const vs = req.client.lavalinkVoiceStates?.[gId];
                const musicOwnsVoice = owner === 'music' || (!owner && Boolean(vs && vs.channelId));
                const hasPlayback = Boolean(queue && queue.nowPlaying);

                if (hasPlayback || musicOwnsVoice) {
                    if (req.client.lavalink) {
                        try { await req.client.lavalink.destroyPlayer(gId); } catch {}
                    }
                    if (req.client.queueManager) {
                        req.client.queueManager.delete(gId);
                    }
                    if (!owner || owner === 'music') {
                        if (req.client.lavalinkVoiceStates) delete req.client.lavalinkVoiceStates[gId];
                        if (req.client._muteState) delete req.client._muteState[gId];
                        if (req.client._deafState) delete req.client._deafState[gId];
                        if (musicOwnsVoice || hasPlayback) {
                            voiceOwnership.sendVoiceState(req.client, gId, null, { selfMute: false, selfDeaf: false });
                        }
                        voiceOwnership.release(req.client, gId, 'music');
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

    // Pause/resume (#18): menjeda TANPA menghapus antrean (Stop memutus voice
    // + menghapus antrean). Lavalink sudah mendukung payload `paused`
    // (music/lavalink.js updatePlayerProperties) dan queue punya field
    // `paused` (music/queue.js) — endpoint ini hanya menyambungkannya.
    // Saat pause, posisi dibekukan (status endpoint menghitung posisi dari
    // lastUpdate hanya bila tidak paused); saat resume, lastUpdate di-reset.
    app.post('/api/music/pause', async (req, res) => {
        try {
            const { guildId } = req.body;
            const queues = req.client.queueManager ? req.client.queueManager.getAll() : new Map();
            const targetGuildIds = guildId ? [guildId] : Array.from(queues.keys());

            for (const gId of targetGuildIds) {
                const queue = queues.get(gId);
                if (queue && queue.nowPlaying) {
                    if (queue.paused) {
                        return res.json({ success: true, paused: true, message: 'Already paused' });
                    }
                    if (req.client.lavalink) {
                        await req.client.lavalink.updatePlayerProperties(gId, { paused: true });
                    }
                    if (queue.lastUpdate) {
                        queue.position = Math.min(
                            (queue.position || 0) + (Date.now() - queue.lastUpdate),
                            queue.nowPlaying.info.length
                        );
                    }
                    queue.lastUpdate = Date.now();
                    queue.paused = true;
                    return res.json({ success: true, paused: true });
                }
            }
            res.json({ success: false, message: 'No music is playing' });
        } catch (e) {
            console.error(e);
            res.status(500).json({ success: false, message: e.message });
        }
    });

    app.post('/api/music/resume', async (req, res) => {
        try {
            const { guildId } = req.body;
            const queues = req.client.queueManager ? req.client.queueManager.getAll() : new Map();
            const targetGuildIds = guildId ? [guildId] : Array.from(queues.keys());

            for (const gId of targetGuildIds) {
                const queue = queues.get(gId);
                if (queue && queue.nowPlaying) {
                    if (!queue.paused) {
                        return res.json({ success: true, paused: false, message: 'Already playing' });
                    }
                    if (req.client.lavalink) {
                        await req.client.lavalink.updatePlayerProperties(gId, { paused: false });
                    }
                    queue.lastUpdate = Date.now();
                    queue.paused = false;
                    return res.json({ success: true, paused: false });
                }
            }
            res.json({ success: false, message: 'No music is playing' });
        } catch (e) {
            console.error(e);
            res.status(500).json({ success: false, message: e.message });
        }
    });

    app.post('/api/music/skip', async (req, res) => {
        try {
            const { guildId } = req.body;
            if (!req.client.queueManager) return res.json({ success: false, message: 'No music playing' });
            const queues = req.client.queueManager.getAll();
            const targetGuildIds = guildId ? [guildId] : Array.from(queues.keys());

            for (const gId of targetGuildIds) {
                const queue = queues.get(gId);
                if (queue && queue.nowPlaying) {
                    if (queue.autoplay && queue.songs.length < 5) await req.client.queueManager.fillAutoplayQueue(req.client, gId);

                    if (!queue.songs || queue.songs.length === 0) {
                        if (req.client.lavalink) await req.client.lavalink.destroyPlayer(gId);
                        req.client.queueManager.delete(gId);
                        return res.json({ success: true });
                    }

                    const voiceState = req.client.lavalinkVoiceStates ? req.client.lavalinkVoiceStates[gId] : null;
                    if (!voiceState || !voiceState.token || !voiceState.sessionId || !voiceState.endpoint) {
                        return res.json({ success: false, message: 'Voice state not ready, try again' });
                    }

                    const nextSong = req.client.queueManager.getNext(gId);
                    if (!nextSong) {
                        if (req.client.lavalink) await req.client.lavalink.destroyPlayer(gId);
                        req.client.queueManager.delete(gId);
                    } else {
                        req.client.queueManager.addToHistory(gId, queue.nowPlaying);
                        req.client.queueManager.setNowPlaying(gId, nextSong);
                        queue.paused = false;
                        await req.client.lavalink.updatePlayer(gId, nextSong, voiceState, {
                            volume: queue.volume,
                            filters: queue.filters,
                            paused: false,
                        });
                    }
                    return res.json({ success: true });
                }
            }
            res.json({ success: false, message: 'No music playing' });
        } catch (e) { console.error(e); res.json({ success: false }); }
    });

    app.post('/api/music/previous', async (req, res) => {
        try {
            const { guildId } = req.body;
            if (!req.client.queueManager) return res.json({ success: false, message: 'No previous song' });
            const queues = req.client.queueManager.getAll();
            const targetGuildIds = guildId ? [guildId] : Array.from(queues.keys());

            for (const gId of targetGuildIds) {
                const queue = queues.get(gId);
                if (queue && queue.nowPlaying && queue.history.length > 0) {
                    const voiceState = req.client.lavalinkVoiceStates ? req.client.lavalinkVoiceStates[gId] : null;
                    if (!voiceState || !voiceState.token || !voiceState.sessionId || !voiceState.endpoint) {
                        return res.json({ success: false, message: 'Voice state not ready, try again' });
                    }
                    const prev = queue.history.pop();
                    queue.songs.unshift(queue.nowPlaying);
                    req.client.queueManager.setNowPlaying(gId, prev);
                    queue.paused = false;
                    await req.client.lavalink.updatePlayer(gId, prev, voiceState, {
                        volume: queue.volume,
                        filters: queue.filters,
                        paused: false,
                    });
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
        const { guildId, mode } = req.body;
        try {
            const queue = req.client.queueManager ? req.client.queueManager.get(guildId) : null;
            if (queue && req.client.lavalink) {
                const validModes = ['off', 'track', 'queue'];
                const normalizedMode = typeof mode === 'string'
                    ? (mode.toLowerCase() === 'none' ? 'off' : mode.toLowerCase())
                    : null;
                if (normalizedMode && validModes.includes(normalizedMode)) {
                    queue.loop = normalizedMode;
                } else {
                    const currentLoop = queue.loop || 'off';
                    if (currentLoop === 'off' || currentLoop === 'none') queue.loop = 'track';
                    else if (currentLoop === 'track') queue.loop = 'queue';
                    else queue.loop = 'off';
                }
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
        const numericAmount = Number(amount);
        if (!Number.isFinite(numericAmount)) {
            return res.status(400).json({ success: false, message: 'Invalid seek amount' });
        }
        try {
            const queue = req.client.queueManager ? req.client.queueManager.get(guildId) : null;
            if (queue && req.client.lavalink && queue.nowPlaying) {
                // Hitung posisi aktual dengan accountin elapsed sejak lastUpdate terakhir
                const elapsed = queue.lastUpdate ? Date.now() - queue.lastUpdate : 0;
                const currentPosition = Math.min(
                    (queue.position || 0) + (queue.paused ? 0 : elapsed),
                    queue.nowPlaying.info.length
                );
                let newPosition = currentPosition + numericAmount;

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
            if (!req.client.queueManager) {
                return res.status(503).json({ success: false, message: 'Queue manager unavailable' });
            }
            if (typeof name !== 'string' || !name) {
                return res.status(400).json({ success: false, message: 'Invalid playlist name' });
            }
            const pltPath = path.join(__dirname, '../data/playlists.json');
            if (!fs.existsSync(pltPath)) return res.json({ success: false, message: 'No playlists found' });

            const data = JSON.parse(fs.readFileSync(pltPath, 'utf8'));
            const playlist = data && typeof data === 'object' && Object.hasOwn(data, name) ? data[name] : null;
            if (!Array.isArray(playlist) || playlist.length === 0) return res.json({ success: false, message: 'Playlist not found or empty' });

            const voiceState = req.client.lavalinkVoiceStates ? req.client.lavalinkVoiceStates[guildId] : null;
            if (!voiceState || !voiceState.token || !voiceState.sessionId || !voiceState.endpoint) {
                return res.json({ success: false, message: 'Bot not connected to voice in this server' });
            }

            let queue = req.client.queueManager.get(guildId);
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
                    req.client.queueManager.setNowPlaying(guildId, nextSong);
                    queue.paused = false;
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
        const { guildId, channelId } = req.body || {};
        try {
            const gid = guildId != null ? String(guildId).trim() : '';
            const cid = channelId != null ? String(channelId).trim() : '';
            if (!gid || !cid) {
                return res.status(400).json({ success: false, message: 'Server dan channel wajib dipilih' });
            }
            const guild = req.client.guilds?.cache?.get(gid);
            if (!guild) {
                return res.status(404).json({ success: false, message: 'Bot tidak ada di server itu' });
            }

            const channel = guild.channels?.cache?.get(cid);
            if (!channel) {
                return res.status(404).json({ success: false, message: 'Voice channel tidak ditemukan di server itu' });
            }
            if (typeof channel.isVoice === 'function' || channel.type !== undefined) {
                const isVoice = typeof channel.isVoice === 'function'
                    ? Boolean(channel.isVoice())
                    : (channel.type === 'GUILD_VOICE' || channel.type === 'GUILD_STAGE_VOICE' || channel.type === 2 || channel.type === 13);
                if (!isVoice) {
                    return res.status(400).json({ success: false, message: 'Channel yang dipilih bukan voice/stage channel' });
                }
            }

            // Stop conflicting bot modules ONLY in the same guild
            await stopConflictingModulesSameGuild(req.client, gid);

            if (req.client._muteState) delete req.client._muteState[gid];
            if (req.client._deafState) delete req.client._deafState[gid];
            if (req.client.lavalinkVoiceStates && req.client.lavalinkVoiceStates[gid]?.channelId !== cid) {
                delete req.client.lavalinkVoiceStates[gid];
            }

            voiceOwnership.claim(req.client, gid, 'music', cid);
            const sent = voiceOwnership.sendVoiceState(req.client, gid, cid, {
                selfMute: false,
                selfDeaf: false,
            });
            if (!sent) {
                voiceOwnership.release(req.client, gid, 'music');
                return res.status(500).json({ success: false, message: 'WebSocket shard tidak tersedia' });
            }

            // Wait up to 3000ms (polling every 100ms) for lavalinkVoiceStates[gid] to populate
            const deadline = Date.now() + 3000;
            while (Date.now() < deadline) {
                const vs = req.client.lavalinkVoiceStates?.[gid];
                if (vs && vs.token && vs.sessionId && vs.endpoint) break;
                await new Promise(resolve => setTimeout(resolve, 100));
            }

            res.json({ success: true });
        } catch (e) {
            console.error(e);
            res.status(500).json({ success: false, message: e.message || 'Gagal join voice' });
        }
    });

    app.post('/api/music/leave', async (req, res) => {
        const { guildId } = req.body || {};
        try {
            const gid = guildId != null ? String(guildId).trim() : '';
            if (!gid) {
                return res.status(400).json({ success: false, message: 'guildId required' });
            }

            const owner = voiceOwnership.getOwner(req.client, gid);
            const hasVoiceState = Boolean(req.client.lavalinkVoiceStates && req.client.lavalinkVoiceStates[gid]);
            const hasQueue = Boolean(req.client.queueManager && req.client.queueManager.get(gid));
            const musicActiveHere = owner === 'music' || (!owner && (hasVoiceState || hasQueue));

            if (req.client.queueManager) req.client.queueManager.delete(gid);
            if (req.client.lavalink) {
                try { await req.client.lavalink.destroyPlayer(gid); } catch {}
            }

            if (!owner || owner === 'music') {
                if (req.client.lavalinkVoiceStates) delete req.client.lavalinkVoiceStates[gid];
                if (req.client._muteState) delete req.client._muteState[gid];
                if (req.client._deafState) delete req.client._deafState[gid];
            }

            // ONLY send OP 4 disconnect if Music owns this guild (or had active music voiceState/queue)
            // NEVER kick another Discord device (PC/mobile) or another bot subsystem!
            if (musicActiveHere) {
                voiceOwnership.sendVoiceState(req.client, gid, null, {
                    selfMute: false,
                    selfDeaf: false,
                });
            }

            voiceOwnership.release(req.client, gid, 'music');

            res.json({ success: true });
        } catch (e) {
            console.error(e);
            res.status(500).json({ success: false, message: e.message || 'Gagal leave' });
        }
    });


    app.post('/api/music/mute', async (req, res) => {
        const { guildId } = req.body || {};
        try {
            const gid = guildId != null ? String(guildId).trim() : '';
            if (!gid) return res.status(400).json({ success: false, message: 'guildId required' });

            const guild = req.client.guilds?.cache?.get(gid);
            if (!guild) return res.status(404).json({ success: false, message: 'Guild not found' });

            const owner = voiceOwnership.getOwner(req.client, gid);
            if (owner && owner !== 'music') {
                return res.status(400).json({ success: false, error: 'Music is not connected in this guild' });
            }

            // ONLY resolve from Music's own voiceState or ownership entry (NEVER guild.me.voice)
            const vs = req.client.lavalinkVoiceStates && req.client.lavalinkVoiceStates[gid];
            const entry = voiceOwnership.getEntry(req.client, gid);
            const channelId = (vs && vs.channelId) || (entry && entry.owner === 'music' ? entry.channelId : null) || null;
            if (!channelId) {
                return res.status(400).json({ success: false, error: 'Bot is not in a voice channel' });
            }

            if (!req.client._muteState) req.client._muteState = {};
            const prevMuted = Boolean(req.client._muteState[gid]);
            req.client._muteState[gid] = !prevMuted;
            const isMuted = req.client._muteState[gid];
            const currentDeaf = Boolean(req.client._deafState?.[gid]);

            voiceOwnership.sendVoiceState(req.client, gid, channelId, {
                selfMute: isMuted,
                selfDeaf: currentDeaf,
            });

            res.json({ success: true, muted: isMuted });
        } catch (e) {
            console.error(e);
            res.status(500).json({ success: false, message: e.message });
        }
    });


    app.post('/api/music/deaf', async (req, res) => {
        const { guildId } = req.body || {};
        try {
            const gid = guildId != null ? String(guildId).trim() : '';
            if (!gid) return res.status(400).json({ success: false, message: 'guildId required' });

            const guild = req.client.guilds?.cache?.get(gid);
            if (!guild) return res.status(404).json({ success: false, message: 'Guild not found' });

            const owner = voiceOwnership.getOwner(req.client, gid);
            if (owner && owner !== 'music') {
                return res.status(400).json({ success: false, error: 'Music is not connected in this guild' });
            }

            const vs = req.client.lavalinkVoiceStates && req.client.lavalinkVoiceStates[gid];
            const entry = voiceOwnership.getEntry(req.client, gid);
            const channelId = (vs && vs.channelId) || (entry && entry.owner === 'music' ? entry.channelId : null) || null;
            if (!channelId) {
                return res.status(400).json({ success: false, error: 'Bot is not in a voice channel' });
            }

            if (!req.client._deafState) req.client._deafState = {};
            const prevDeaf = Boolean(req.client._deafState[gid]);
            req.client._deafState[gid] = !prevDeaf;
            const isDeafened = req.client._deafState[gid];
            const currentMute = Boolean(req.client._muteState?.[gid]);

            voiceOwnership.sendVoiceState(req.client, gid, channelId, {
                selfMute: currentMute,
                selfDeaf: isDeafened,
            });

            res.json({ success: true, deafened: isDeafened });
        } catch (e) {
            console.error(e);
            res.status(500).json({ success: false, message: e.message });
        }
    });

    app.post('/api/music/play', async (req, res) => {
        const { guildId, query } = req.body || {};
        if (!guildId || !query) return res.json({ success: false, message: 'Missing args' });

        try {
            if (req.client.ttsMap && typeof req.client.ttsMap.delete === 'function') {
                req.client.ttsMap.delete(String(guildId));
            }
            const { playLogic } = require('../commands/play');
            const result = await playLogic(req.client, String(guildId), query); // Use req.client (per-session account)
            if (result && !result.success) {
                return res.json({ ...result, message: result.message || result.reason || 'Failed to play track' });
            }
            res.json(result);
        } catch (e) { console.error(e); res.json({ success: false, message: e.message }); }
    });

};
