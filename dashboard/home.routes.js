const fs = require('fs');
const path = require('path');
const { getStore } = require('../utils/jsonStore');
const voiceOwnership = require('../utils/voiceOwnership');

const afkLogPath = path.join(__dirname, '..', 'data', 'afklog.json');
const afkLogStore = getStore(afkLogPath, {
    defaultValue: () => [],
    indent: 2,
    normalize: (data) => (Array.isArray(data) ? data : []),
});

function getRequestAccountIndex(req) {
    // Sumber kebenaran utama: req.accountIndex dari auth guard (sudah
    // di-clamp ke akun valid) supaya file status_N/rpc_N selalu milik akun
    // yang sama dengan yang ditampilkan UI (nomor token = indeks + 1).
    const guarded = Number(req.accountIndex);
    if (Number.isInteger(guarded) && guarded >= 0) return guarded + 1;

    const direct = Number(req.client?.accountIndex ?? req.client?._accountIndex);
    if (Number.isInteger(direct) && direct > 0) return direct;

    const cookieIndex = Number.parseInt(req.cookies?.active_account || '0', 10);
    return (Number.isInteger(cookieIndex) && cookieIndex >= 0 ? cookieIndex : 0) + 1;
}

module.exports = (app, ctx = {}) => {
    app.get("/api/latency", (req, res) => {
        if (!req.client?.user) {
            return res.status(503).json({ success: false, error: 'Client not ready' });
        }
        const uptimeMs = req.client.uptime || 0;
        const ping = req.client.ws?.ping;
        const statusManager = require('../commands/statusManager');
        const accountIndex = getRequestAccountIndex(req);
        const statusData = statusManager.loadData(accountIndex);

        res.json({
            latency: typeof ping === 'number' ? ping : -1,
            uptime: Math.floor(uptimeMs / 1000),
            guilds: req.client.guilds?.cache?.size ?? 0,
            commands: req.client.commands ? req.client.commands.size : 0,
            status: req.client.user ? (statusData.status || req.client.presence?.status || 'online') : 'offline',
            customStatus: statusData.custom_status || '',
            emoji: statusData.emoji || '',
            device: statusData.device || 'desktop',
            accountIndex,
            username: req.client.user?.tag || req.client.user?.username || null,
            connected: req.client.ws?.status === 0
        });
    });

    app.post('/update-status', async (req, res) => {
        if (!req.client?.user) {
            return res.status(503).json({ success: false, error: 'Client not ready' });
        }
        try {
            const { status, custom_status, emoji, device } = req.body;

            const statusManager = require('../commands/statusManager');
            const accountIndex = getRequestAccountIndex(req);
            const prevStatus = statusManager.loadData(accountIndex);
            const nextDevice = device !== undefined ? statusManager.normalizeDevice(device) : (prevStatus.device || 'desktop');

            statusManager.saveData({
                status: status,
                custom_status: custom_status,
                emoji: emoji,
                device: nextDevice
            }, accountIndex);

            const deviceResult = statusManager.applyClientDeviceProperties(req.client, nextDevice, {
                reconnect: prevStatus.device !== nextDevice
            });

            // Trigger update via RPC Manager (which merges RPC + Status)
            const rpcManager = require('../commands/rpcManager');
            if (!deviceResult.reconnecting) {
                await rpcManager.setPresence(req.client, rpcManager.loadData(accountIndex), accountIndex);
            }

            if (req.xhr || req.headers.accept && req.headers.accept.indexOf('json') > -1) {
                return res.json({
                    success: true,
                    message: deviceResult.reconnecting ? 'Status updated! Reconnecting to apply device icon...' : 'Status updated!',
                    accountIndex,
                    status,
                    custom_status,
                    emoji,
                    device: nextDevice,
                    reconnecting: deviceResult.reconnecting
                });
            }

            res.redirect('/');
        } catch (error) {
            console.error(error);
            if (req.xhr || (req.headers.accept && req.headers.accept.indexOf('json') > -1)) {
                return res.status(500).json({ success: false, message: error.message });
            }
            res.redirect('/?error=' + encodeURIComponent(error.message));
        }
    });

    // --- API & Routes ---

    // Live Logs Endpoint
    app.get('/api/logs', (req, res) => {
        res.json(afkLogStore.get());
    });

    // Lightweight live status summary for sidebar badges, overview widgets & command palette
    app.get('/api/live-summary', (req, res) => {
        const accNum = getRequestAccountIndex(req);

        const stream = {
            isRunning: false,
            status: 'idle',
            guildName: '',
            channelName: '',
            sessionElapsedMs: 0,
            configured: false,
        };
        try {
            const { manager } = require('../streaming/manager');
            const st = manager.getStatus(accNum, req.client);
            if (st) {
                stream.isRunning = Boolean(st.isRunning);
                stream.status = st.status || 'idle';
                stream.guildName = st.guildName || '';
                stream.channelName = st.channelName || '';
                stream.sessionElapsedMs = Number(st.sessionElapsedMs) || 0;
                stream.configured = Boolean(st.config?.guildId && st.config?.channelId);
            }
        } catch { /* fallback defaults */ }

        const afk = { isOn: false, reason: '', logsEnabled: false };
        try {
            const afkPath = path.join(__dirname, '..', 'data', `afk_${accNum}.json`);
            if (fs.existsSync(afkPath)) {
                const parsed = JSON.parse(fs.readFileSync(afkPath, 'utf8'));
                if (parsed && typeof parsed === 'object') {
                    afk.isOn = Boolean(parsed.isOn);
                    afk.reason = typeof parsed.reason === 'string' ? parsed.reason : '';
                    afk.logsEnabled = Boolean(parsed.logsEnabled);
                }
            }
        } catch { /* fallback defaults */ }

        const music = {
            isPlaying: false,
            paused: false,
            isConnectedToVoice: false,
            title: '',
            channelName: '',
            activeGuildId: null,
        };
        try {
            const client = req.client;
            const resolveChannelName = (guild, cid) => {
                if (!guild || !cid) return '';
                const ch = guild.channels?.cache?.get(String(cid));
                if (ch?.name) return ch.name;
                if (guild.me?.voice?.channel?.name && String(guild.me.voice.channelId || '') === String(cid)) {
                    return guild.me.voice.channel.name;
                }
                return '';
            };

            const queues = client?.queueManager?.getAll ? client.queueManager.getAll() : null;
            let found = false;
            if (queues) {
                for (const [guildId, queue] of queues) {
                    if (queue?.nowPlaying) {
                        const owner = voiceOwnership.getOwner(client, guildId);
                        const vs = client.lavalinkVoiceStates?.[guildId];
                        if (owner && owner !== 'music') continue;
                        if (owner !== 'music' && !vs?.channelId) continue;

                        const guild = client.guilds?.cache?.get(guildId);
                        const cid = vs?.channelId || voiceOwnership.getEntry(client, guildId)?.channelId || null;
                        music.activeGuildId = guildId;
                        music.paused = Boolean(queue.paused);
                        music.isPlaying = !queue.paused;
                        music.isConnectedToVoice = true;
                        music.title = String(queue.nowPlaying?.info?.title || '');
                        music.channelName = resolveChannelName(guild, cid);
                        found = true;
                        break;
                    }
                }
            }
            if (!found && client) {
                const owned = voiceOwnership.getOwnedGuilds(client, 'music');
                for (const entry of owned) {
                    const guildId = entry.guildId;
                    const vs = client.lavalinkVoiceStates?.[guildId];
                    const cid = vs?.channelId || entry.channelId || null;
                    if (!cid) continue;
                    const guild = client.guilds?.cache?.get(guildId);
                    music.activeGuildId = guildId;
                    music.isConnectedToVoice = true;
                    music.channelName = resolveChannelName(guild, cid);
                    found = true;
                    break;
                }
            }
        } catch { /* fallback defaults */ }

        const quest = { isRunning: false };
        try {
            quest.isRunning = Boolean(req.client?.token && ctx.questRunning?.(req.client.token));
        } catch { /* fallback defaults */ }

        const worker = { slim: false };
        try {
            worker.slim = Boolean(require('../utils/config').SLIM_MODE);
        } catch { /* fallback defaults */ }

        res.json({ success: true, stream, afk, music, quest, worker });
    });

};
