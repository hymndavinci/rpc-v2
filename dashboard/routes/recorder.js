// Dipindah verbatim dari dashboard/commands.routes.js (#26b).
// Satu require rec di atas menggantikan 8x require di dalam handler.
// rec.js sudah ter-load sejak startup oleh loader command index.js,
// jadi require ini hanya mengambil dari cache — tanpa perubahan perilaku.
const fs = require('fs');
const path = require('path');
const recManager = require('../../commands/rec');
const voiceOwnership = require('../../utils/voiceOwnership');

module.exports = (app, _ctx = {}) => {
    function ensureClientReady(req, res) {
        if (!req.client?.user) {
            res.status(503).json({ success: false, error: 'Client not ready' });
            return false;
        }
        return true;
    }

    // --- RECORDER Routes ---
    app.get('/api/recorder/status', (req, res) => {
        if (!ensureClientReady(req, res)) return;
        const userId = req.client.user.id;
        let recordingStatus = false;
        let recordingTime = 0;
        let activeGuildId = null;
        let channelId = null;
        let guildName = '';
        let channelName = '';
        let guildIcon = '';
    
        for (const [key, session] of recManager.activeSessions.entries()) {
            const sessionAccountId = session?.accountId || session?.clientId || null;
            if (sessionAccountId && String(sessionAccountId) !== String(userId)) continue;
            const keyStr = String(key);
            if (keyStr.includes(':') && !keyStr.startsWith(`${userId}:`)) continue;
            const gid = session?.guildId || (keyStr.includes(':') ? keyStr.split(':').slice(1).join(':') : keyStr);
            if (!sessionAccountId && !keyStr.includes(':') && !req.client.guilds.cache.has(gid)) continue;
            activeGuildId = gid;
            channelId = session.channelId;
            guildName = session.guildName;
            channelName = session.channelName;
            const g = req.client.guilds.cache.get(gid);
            guildIcon = g ? g.iconURL({ dynamic: true }) : '';
            recordingStatus = true;
            recordingTime = Date.now() - session.recordingStartTime;
            break;
        }
    
        if (!activeGuildId) {
            // Hanya cek koneksi voice milik bot sendiri (@discordjs/voice), bukan
            // guild.members.cache.voice milik device lain (PC/HP) user yang sedang
            // nongkrong di server lain. Dengan begitu user bisa tetap di VC Server 1
            // sambil memilih & merekam VC Server 2 tanpa harus keluar voice dulu.
            try {
                const { getVoiceConnections, VoiceConnectionStatus } = require('@discordjs/voice');
                const conns = typeof getVoiceConnections === 'function' ? getVoiceConnections(userId) : null;
                if (conns) {
                    for (const [gId, conn] of conns.entries()) {
                        if (voiceOwnership.getOwner(req.client, gId) === 'tts') continue;
                        const st = conn?.state?.status;
                        if (!st || st === VoiceConnectionStatus.Destroyed || st === VoiceConnectionStatus.Disconnected) continue;
                        const guild = req.client.guilds.cache.get(gId);
                        const chId = conn?.joinConfig?.channelId || null;
                        if (!guild || !chId) continue;
                        activeGuildId = gId;
                        channelId = chId;
                        guildName = guild.name;
                        channelName = guild.channels?.cache?.get(chId)?.name || '';
                        guildIcon = guild.iconURL({ dynamic: true }) || '';
                        break;
                    }
                }
            } catch (_) {}
        }
    
        const filter = typeof recManager.getRecorderFilter === 'function'
            ? recManager.getRecorderFilter(req.client)
            : { ignoreBots: true, mutedUserIds: [] };
        const voiceMembers = activeGuildId && channelId && typeof recManager.getVoiceChannelMembers === 'function'
            ? recManager.getVoiceChannelMembers(req.client, activeGuildId, channelId)
            : [];

        let isMuted = false;
        if (activeGuildId) {
            try {
                const { getVoiceConnection } = require('@discordjs/voice');
                const conn = getVoiceConnection(activeGuildId, userId);
                isMuted = Boolean(conn?.joinConfig?.selfMute);
            } catch (_) {}
        }

        res.json({
            isConnectedToVoice: !!activeGuildId,
            isMuted,
            isPlayingRecording: Boolean(
                activeGuildId && (
                    recManager.playbackPlayers.has(`${userId}:${activeGuildId}`) ||
                    recManager.playbackPlayers.has(activeGuildId)
                )
            ),
            isRecording: recordingStatus,
            activeGuildId,
            channelId,
            guildName,
            channelName,
            guildIcon,
            recordingTime,
            ignoreBots: filter.ignoreBots,
            mutedUserIds: filter.mutedUserIds,
            voiceMembers,
            recordings: recManager.loadMeta()
        });
    });

    app.post('/api/recorder/mute', (req, res) => {
        if (!ensureClientReady(req, res)) return;
        try {
            if (typeof recManager.setSelfMuteDirect !== 'function') {
                return res.status(501).json({ success: false, error: 'Recorder mute unavailable' });
            }
            const body = req.body && typeof req.body === 'object' ? req.body : {};
            const result = recManager.setSelfMuteDirect(
                req.client,
                body.guildId,
                typeof body.muted === 'boolean' ? body.muted : undefined,
            );
            res.json({ success: true, isMuted: result.isMuted });
        } catch (e) {
            res.status(e.statusCode || 500).json({ success: false, error: e.message });
        }
    });

    app.post('/api/recorder/filter', (req, res) => {
        if (!ensureClientReady(req, res)) return;
        try {
            if (typeof recManager.setRecorderFilter !== 'function') {
                return res.status(501).json({ success: false, error: 'Recorder filter unavailable' });
            }
            const body = req.body && typeof req.body === 'object' ? req.body : {};
            const filter = recManager.setRecorderFilter(req.client, {
                ignoreBots: typeof body.ignoreBots === 'boolean' ? body.ignoreBots : undefined,
                mutedUserIds: Array.isArray(body.mutedUserIds) ? body.mutedUserIds : undefined,
                toggleMuteUserId: body.toggleMuteUserId != null ? String(body.toggleMuteUserId) : undefined,
                muted: typeof body.muted === 'boolean' ? body.muted : undefined,
            });
            res.json({ success: true, filter });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });
    
    app.post('/api/recorder/join', async (req, res) => {
        if (!ensureClientReady(req, res)) return;
        try {
            await recManager.joinTargetVC(req.client, req.body.guildId, req.body.channelId);
            res.json({ success: true });
        } catch (e) {
            res.status(e.statusCode || 500).json({ success: false, error: e.message });
        }
    });
    
    app.post('/api/recorder/leave', async (req, res) => {
        if (!ensureClientReady(req, res)) return;
        const guildId = req.body.guildId != null ? String(req.body.guildId) : '';
        if (guildId) {
            if (typeof recManager.getSession === 'function' && recManager.getSession(req.client, guildId)) {
                try {
                    await recManager.stopRecordingDirect(req.client, guildId);
                } catch (_) {}
            }
            if (typeof recManager.stopPlaybackDirect === 'function') {
                try {
                    recManager.stopPlaybackDirect(req.client, guildId);
                } catch (_) {}
            }
        }
        const { getVoiceConnection } = require('@discordjs/voice');
        const conn = guildId ? getVoiceConnection(guildId, req.client.user.id) : null;
        if (conn) {
            try { conn.destroy(); } catch (e) { }
        }
        if (guildId) {
            voiceOwnership.release(req.client, guildId, 'recorder');
        }
        res.json({ success: true });
    });
    
    app.post('/api/recorder/start', async (req, res) => {
        if (!ensureClientReady(req, res)) return;
        try {
            await recManager.startRecordingDirect(req.client, req.body.guildId, req.body.channelId, "Dashboard");
            res.json({ success: true });
        } catch (e) {
            res.status(e.statusCode || 500).json({ success: false, error: e.message });
        }
    });
    
    app.post('/api/recorder/stop', async (req, res) => {
        if (!ensureClientReady(req, res)) return;
        try {
            await recManager.stopRecordingDirect(req.client, req.body.guildId);
            res.json({ success: true });
        } catch (e) {
            res.status(500).json({ error: e.message });
        }
    });
    
    app.post('/api/recorder/play', async (req, res) => {
        if (!ensureClientReady(req, res)) return;
        try {
            await recManager.playRecordingDirect(req.client, req.body.guildId, req.body.filename);
            res.json({ success: true });
        } catch (e) {
            res.status(500).json({ error: e.message });
        }
    });
    
    app.post('/api/recorder/stopplay', (req, res) => {
        if (!ensureClientReady(req, res)) return;
        try {
            recManager.stopPlaybackDirect(req.client, req.body.guildId);
            res.json({ success: true });
        } catch (e) {
            res.status(500).json({ error: e.message });
        }
    });
    
    app.post('/api/recorder/delete', (req, res) => {
        try {
            recManager.deleteRecordingDirect(req.body.filename);
            res.json({ success: true });
        } catch (e) {
            const status = /invalid/i.test(e.message) ? 400 : 500;
            res.status(status).json({ error: e.message });
        }
    });
    
    // #31c: download/stream file rekaman.
    // KONTRAK DENGAN FRONTEND (jangan diubah): GET /api/recorder/download
    // ?filename=<name> — terautentikasi (route ini di belakang auth guard
    // dashboard), filename disanitasi dengan aturan yang sama seperti #3,
    // stream file dari RECORDINGS_DIR dengan Content-Disposition attachment.
    app.get('/api/recorder/download', (req, res) => {
        const filename = req.query.filename;
    
        let filePath;
        try {
            if (typeof recManager.resolveRecordingPath === 'function') {
                // Satu sumber kebenaran dengan play/delete (#3): basename
                // polos .mp3 saja, tolak `..`, `/`, `\`, NUL, dan pastikan hasil
                // akhir tetap di dalam RECORDINGS_DIR.
                filePath = recManager.resolveRecordingPath(filename);
            } else {
                // Fallback bila helper #3 tidak tersedia: aturan yang sama.
                if (typeof filename !== 'string' || !filename ||
                    filename.includes('..') || filename.includes('/') ||
                    filename.includes('\\') || filename.includes('\0') ||
                    filename !== path.basename(filename) ||
                    !/\.mp3$/i.test(filename)) {
                    return res.status(400).json({ success: false, error: 'Invalid filename' });
                }
                const recordingsDir = path.join(__dirname, '..', 'public', 'recordings');
                filePath = path.join(recordingsDir, filename);
                const rel = path.relative(recordingsDir, filePath);
                if (rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel)) {
                    return res.status(400).json({ success: false, error: 'Invalid filename' });
                }
            }
        } catch (e) {
            return res.status(400).json({ success: false, error: 'Invalid filename' });
        }
    
        let stat;
        try {
            stat = fs.lstatSync(filePath);
        } catch {
            return res.status(404).json({ success: false, error: 'Recording not found' });
        }
        if (!stat.isFile()) {
            return res.status(400).json({ success: false, error: 'Invalid filename' });
        }

        if (req.query.inline === '1' || req.query.inline === 'true') {
            return res.sendFile(
                filePath,
                {
                    headers: {
                        'Content-Type': 'audio/mpeg',
                        'Content-Disposition': 'inline',
                    },
                },
                (err) => {
                    if (err && !res.headersSent) {
                        res.status(500).json({ success: false, error: err.message });
                    }
                }
            );
        }

        // res.download men-stream file + header Content-Disposition: attachment.
        res.download(filePath, filename, (err) => {
            if (err && !res.headersSent) {
                res.status(500).json({ success: false, error: err.message });
            }
        });
    });
};
