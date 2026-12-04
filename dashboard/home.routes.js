'use strict';

const voiceOwnership = require('../utils/voiceOwnership');
const alertManager = require('../utils/alertManager');
const sniperManager = require('../utils/sniperManager');
const realtimeHub = require('../utils/realtimeHub');
const { afkLogStore, getAfkStore } = require('./afk.routes');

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

function resolveMusicSummary(client) {
    const music = {
        isPlaying: false,
        paused: false,
        isConnectedToVoice: false,
        title: '',
        channelName: '',
        activeGuildId: null,
    };
    try {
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
                break;
            }
        }
    } catch { /* fallback defaults */ }
    return music;
}

function buildLatencyPayload(client, accountIndex) {
    if (!client?.user) return null;
    const uptimeMs = client.uptime || 0;
    const ping = client.ws?.ping;
    let statusData = {};
    try {
        const statusManager = require('../commands/statusManager');
        statusData = statusManager.loadData(accountIndex) || {};
    } catch { /* fallback defaults */ }

    return {
        latency: typeof ping === 'number' ? ping : -1,
        uptime: Math.floor(uptimeMs / 1000),
        guilds: client.guilds?.cache?.size ?? 0,
        commands: client.commands ? client.commands.size : 0,
        status: client.user ? (statusData.status || client.presence?.status || 'online') : 'offline',
        customStatus: statusData.custom_status || '',
        emoji: statusData.emoji || '',
        device: statusData.device || 'desktop',
        accountIndex,
        username: client.user?.tag || client.user?.username || null,
        connected: client.ws?.status === 0,
    };
}

function buildLiveSummaryPayload(client, accNum, ctx = {}) {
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
        const st = manager.getStatus(accNum, client);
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
        const parsed = getAfkStore(accNum).peek();
        if (parsed && typeof parsed === 'object') {
            afk.isOn = Boolean(parsed.isOn);
            afk.reason = typeof parsed.reason === 'string' ? parsed.reason : '';
            afk.logsEnabled = Boolean(parsed.logsEnabled);
        }
    } catch { /* fallback defaults */ }

    const music = resolveMusicSummary(client);

    const quest = { isRunning: false };
    try {
        quest.isRunning = Boolean(client?.token && ctx.questRunning?.(client.token));
    } catch { /* fallback defaults */ }

    const worker = { slim: false };
    try {
        worker.slim = Boolean(require('../utils/config').SLIM_MODE);
    } catch { /* fallback defaults */ }

    const sniper = { enabled: false, total: 0 };
    try {
        const cfg = sniperManager.getConfig(accNum);
        const stats = sniperManager.getStats(accNum);
        sniper.enabled = Boolean(cfg?.enabled);
        sniper.total = Number(stats?.total) || 0;
    } catch { /* fallback defaults */ }

    return { stream, afk, music, quest, worker, sniper };
}

function buildAccountsOverview(clients = [], activeZeroIndex = 0, ctx = {}) {
    if (!Array.isArray(clients)) return [];

    const out = [];
    for (let index = 0; index < clients.length; index += 1) {
        const c = clients[index];
        if (!c) continue;

        const accNum = index + 1;
        let statusData = {};
        try {
            const statusManager = require('../commands/statusManager');
            statusData = statusManager.loadData(accNum) || {};
        } catch { /* fallback defaults */ }

        const modules = {
            rpc: false,
            stream: false,
            music: false,
            afk: false,
            quest: false,
            fisher: false,
            owo: false,
            sniper: false,
        };

        try {
            const rpcManager = require('../commands/rpcManager');
            modules.rpc = Boolean(rpcManager.loadData(accNum)?.enabled);
        } catch { /* ignore */ }

        try {
            const { manager: streamManager } = require('../streaming/manager');
            modules.stream = Boolean(streamManager.getStatus(accNum, c)?.isRunning);
        } catch { /* ignore */ }

        try {
            const m = resolveMusicSummary(c);
            modules.music = Boolean(m.isPlaying || m.isConnectedToVoice);
        } catch { /* ignore */ }

        try {
            modules.afk = Boolean(getAfkStore(accNum).peek()?.isOn);
        } catch { /* ignore */ }

        try {
            modules.quest = Boolean(c.token && ctx?.questRunning?.(c.token));
        } catch { /* ignore */ }

        try {
            const { manager: fisherManager } = require('../farming/fisherManager');
            const st = fisherManager.getStatus(accNum, c);
            modules.fisher = Boolean(st?.runtime?.running ?? st?.running);
        } catch { /* ignore */ }

        try {
            const { manager: owoManager } = require('../farming/owoManager');
            const st = owoManager.getStatus(accNum, c);
            modules.owo = Boolean(st?.runtime?.running ?? st?.running);
        } catch { /* ignore */ }

        try {
            modules.sniper = Boolean(sniperManager.getConfig(accNum)?.enabled);
        } catch { /* ignore */ }

        let avatarUrl = null;
        try {
            avatarUrl = c.user?.displayAvatarURL?.({ dynamic: true, size: 64 }) || null;
        } catch {
            avatarUrl = null;
        }

        const ping = typeof c.ws?.ping === 'number' && Number.isFinite(c.ws.ping)
            ? Math.round(c.ws.ping)
            : -1;

        out.push({
            index,
            number: accNum,
            username: c.user?.username || c.user?.tag || `Account ${accNum}`,
            tag: c.user?.tag || c.user?.username || `Account ${accNum}`,
            avatarUrl,
            ready: Boolean(c.user),
            connected: Boolean(c.user && c.ws?.status === 0),
            ping,
            uptime: Math.floor((c.uptime || 0) / 1000),
            guilds: c.guilds?.cache?.size ?? 0,
            status: c.user ? (statusData.status || c.presence?.status || 'online') : 'offline',
            device: statusData.device || 'desktop',
            isMain: index === 0,
            isActive: index === activeZeroIndex,
            modules,
        });
    }

    return out;
}

function registerHomeRoutes(app, ctx = {}) {
    app.get('/api/latency', (req, res) => {
        const accountIndex = getRequestAccountIndex(req);
        const payload = buildLatencyPayload(req.client, accountIndex);
        if (!payload) {
            return res.status(503).json({ success: false, error: 'Client not ready' });
        }
        res.json(payload);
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
                device: nextDevice,
            }, accountIndex);

            const deviceResult = statusManager.applyClientDeviceProperties(req.client, nextDevice, {
                reconnect: prevStatus.device !== nextDevice,
            });

            // Trigger update via RPC Manager (which merges RPC + Status)
            const rpcManager = require('../commands/rpcManager');
            if (!deviceResult.reconnecting) {
                await rpcManager.setPresence(req.client, rpcManager.loadData(accountIndex), accountIndex);
            }

            realtimeHub.publish('accounts', { accountIndex });

            if (req.xhr || (req.headers.accept && req.headers.accept.indexOf('json') > -1)) {
                return res.json({
                    success: true,
                    message: deviceResult.reconnecting ? 'Status updated! Reconnecting to apply device icon...' : 'Status updated!',
                    accountIndex,
                    status,
                    custom_status,
                    emoji,
                    device: nextDevice,
                    reconnecting: deviceResult.reconnecting,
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
        const summary = buildLiveSummaryPayload(req.client, accNum, ctx);
        res.json({ success: true, ...summary });
    });

    // Multi-Account Overview Matrix
    app.get('/api/accounts/overview', (req, res) => {
        const activeAccount = typeof req.accountIndex === 'number' ? req.accountIndex : 0;
        const accounts = buildAccountsOverview(ctx.clients || [], activeAccount, ctx);
        res.json({ success: true, activeAccount, accounts });
    });

    // Disconnect Alerts Config & Actions
    app.get('/api/alerts/config', (req, res) => {
        res.json({ success: true, config: alertManager.getPublicConfig() });
    });

    app.post('/api/alerts/config', (req, res) => {
        try {
            const config = alertManager.saveConfig(req.body || {});
            res.json({ success: true, config });
        } catch (err) {
            res.status(err.status || 400).json({
                success: false,
                error: err.message || 'Invalid alert configuration.',
            });
        }
    });

    app.post('/api/alerts/test', async (req, res) => {
        const result = await alertManager.sendTestAlert();
        res.json({
            success: true,
            delivered: result.delivered,
            message: result.message,
            config: result.config,
        });
    });

    app.post('/api/alerts/clear', (req, res) => {
        const config = alertManager.clearRecentAlerts();
        res.json({ success: true, config });
    });
}

registerHomeRoutes.buildLatencyPayload = buildLatencyPayload;
registerHomeRoutes.buildLiveSummaryPayload = buildLiveSummaryPayload;
registerHomeRoutes.buildAccountsOverview = buildAccountsOverview;
registerHomeRoutes.getRequestAccountIndex = getRequestAccountIndex;

module.exports = registerHomeRoutes;
