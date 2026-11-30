'use strict';

const { manager: fisherManager } = require('../farming/fisherManager');
const { manager: owoManager } = require('../farming/owoManager');

const FISHER_ACTIONS = new Set(['sell', 'daily', 'profile', 'more_fish', 'more_treasures']);
const OWO_ACTIONS = new Set(['hunt', 'battle', 'daily', 'cash', 'zoo', 'inv', 'sell']);

function getAccountNumber(req) {
    const idx = Number(req?.accountIndex);
    return (Number.isInteger(idx) && idx >= 0 ? idx : 0) + 1;
}

function hasActiveClient(req) {
    return Boolean(req.client && req.client.user);
}

function waitingResponse(res) {
    return res.status(503).json({ success: false, error: 'Waiting for accounts to load...' });
}

function isTextOrNewsChannel(channel) {
    if (!channel) return false;
    return (
        channel.type === 'GUILD_TEXT' ||
        channel.type === 'GUILD_NEWS' ||
        channel.type === 0 ||
        channel.type === 5
    );
}

function extractStartPatch(body) {
    const src = body && typeof body === 'object' ? body : {};
    const patch = {};
    if (typeof src.guildId === 'string' && src.guildId.trim()) {
        patch.guildId = src.guildId;
    }
    if (typeof src.channelId === 'string' && src.channelId.trim()) {
        patch.channelId = src.channelId;
    }
    return patch;
}

function errorMessage(err, fallback) {
    if (err && typeof err === 'object' && typeof err.message === 'string' && err.message) {
        return err.message;
    }
    if (typeof err === 'string' && err) return err;
    return fallback;
}

module.exports = (app, _ctx = {}) => {
    // --- SHARED GUILD / CHANNEL PICKER ROUTES ---

    app.get('/api/farming/guilds', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const cache = req.client.guilds?.cache;
        const guilds = Array.from(cache ? cache.values() : [])
            .map((g) => ({
                id: g.id,
                name: g.name || '',
                iconUrl: typeof g.iconURL === 'function' ? (g.iconURL({ dynamic: true, size: 64 }) || null) : null,
            }))
            .sort((a, b) => a.name.localeCompare(b.name));
        res.json({ success: true, guilds });
    });

    app.get('/api/farming/channels/:guildId', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const guildId = String(req.params.guildId || '');
        const guild = req.client.guilds?.cache?.get(guildId);
        if (!guild) {
            return res.status(404).json({ success: false, error: 'Guild not found' });
        }

        const cache = guild.channels?.cache;
        const channels = Array.from(cache ? cache.values() : [])
            .filter(isTextOrNewsChannel)
            .sort((a, b) => {
                const posA = Number(a.position ?? a.rawPosition ?? 0);
                const posB = Number(b.position ?? b.rawPosition ?? 0);
                return (posA - posB) || String(a.name || '').localeCompare(String(b.name || ''));
            })
            .map((c) => {
                const parentName =
                    c.parent?.name ||
                    (c.parentId ? cache?.get(c.parentId)?.name : null) ||
                    null;
                return {
                    id: c.id,
                    name: c.name || '',
                    type: c.type,
                    parentName,
                };
            });

        res.json({ success: true, channels });
    });

    // --- VIRTUAL FISHER ROUTES ---

    app.get('/api/farming/fisher/status', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const accNum = getAccountNumber(req);
        res.json({ success: true, ...fisherManager.getStatus(accNum, req.client) });
    });

    app.post('/api/farming/fisher/config', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const accNum = getAccountNumber(req);
        try {
            fisherManager.saveConfig(accNum, req.body);
            res.json({ success: true, ...fisherManager.getStatus(accNum, req.client) });
        } catch (err) {
            res.status(400).json({ success: false, error: errorMessage(err, 'Failed to save Fisher config') });
        }
    });

    app.post('/api/farming/fisher/start', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const accNum = getAccountNumber(req);
        try {
            const patch = extractStartPatch(req.body);
            if (Object.keys(patch).length > 0) {
                fisherManager.saveConfig(accNum, patch);
            }
            const result = fisherManager.start(accNum, req.client);
            if (result && result.ok === false) {
                return res.status(400).json({ success: false, error: result.error || 'Failed to start Virtual Fisher' });
            }
            res.json({ success: true, ...fisherManager.getStatus(accNum, req.client) });
        } catch (err) {
            res.status(400).json({ success: false, error: errorMessage(err, 'Failed to start Virtual Fisher') });
        }
    });

    app.post('/api/farming/fisher/stop', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const accNum = getAccountNumber(req);
        try {
            const result = fisherManager.stop(accNum);
            if (result && result.ok === false) {
                return res.status(400).json({ success: false, error: result.error || 'Failed to stop Virtual Fisher' });
            }
            res.json({ success: true, ...fisherManager.getStatus(accNum, req.client) });
        } catch (err) {
            res.status(400).json({ success: false, error: errorMessage(err, 'Failed to stop Virtual Fisher') });
        }
    });

    app.post('/api/farming/fisher/pause', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const accNum = getAccountNumber(req);
        try {
            const result = fisherManager.pause(accNum);
            if (result && result.ok === false) {
                return res.status(400).json({ success: false, error: result.error || 'Failed to pause Virtual Fisher' });
            }
            res.json({ success: true, ...fisherManager.getStatus(accNum, req.client) });
        } catch (err) {
            res.status(400).json({ success: false, error: errorMessage(err, 'Failed to pause Virtual Fisher') });
        }
    });

    app.post('/api/farming/fisher/resume', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const accNum = getAccountNumber(req);
        try {
            const result = fisherManager.resume(accNum, req.client);
            if (result && result.ok === false) {
                return res.status(400).json({ success: false, error: result.error || 'Failed to resume Virtual Fisher' });
            }
            const extra = result && typeof result.message === 'string' ? { message: result.message } : {};
            res.json({ success: true, ...extra, ...fisherManager.getStatus(accNum, req.client) });
        } catch (err) {
            res.status(400).json({ success: false, error: errorMessage(err, 'Failed to resume Virtual Fisher') });
        }
    });

    app.post('/api/farming/fisher/skip-break', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const accNum = getAccountNumber(req);
        try {
            const result = fisherManager.skipBreak(accNum);
            const skipped = Boolean(result === true || (result && result.ok !== false && result.skipped !== false));
            res.json({ success: true, skipped, ...fisherManager.getStatus(accNum, req.client) });
        } catch (err) {
            res.status(400).json({ success: false, error: errorMessage(err, 'Failed to skip break') });
        }
    });

    app.post('/api/farming/fisher/action', async (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const accNum = getAccountNumber(req);
        const action = typeof req.body?.action === 'string' ? req.body.action.trim().toLowerCase() : '';
        if (!FISHER_ACTIONS.has(action)) {
            return res.status(400).json({
                success: false,
                error: `Invalid action '${action || ''}'. Allowed: ${Array.from(FISHER_ACTIONS).join(', ')}`,
            });
        }
        try {
            const result = await fisherManager.triggerAction(accNum, req.client, action);
            if (result && result.ok === false) {
                return res.status(400).json({ success: false, error: result.error || `Failed to trigger ${action}` });
            }
            res.json({ success: true, action, ...fisherManager.getStatus(accNum, req.client) });
        } catch (err) {
            res.status(400).json({ success: false, error: errorMessage(err, `Failed to trigger ${action}`) });
        }
    });

    // --- OWO BOT ROUTES ---

    app.get('/api/farming/owo/status', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const accNum = getAccountNumber(req);
        res.json({ success: true, ...owoManager.getStatus(accNum, req.client) });
    });

    app.post('/api/farming/owo/config', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const accNum = getAccountNumber(req);
        try {
            owoManager.saveConfig(accNum, req.body);
            res.json({ success: true, ...owoManager.getStatus(accNum, req.client) });
        } catch (err) {
            res.status(400).json({ success: false, error: errorMessage(err, 'Failed to save OwO config') });
        }
    });

    app.post('/api/farming/owo/start', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const accNum = getAccountNumber(req);
        try {
            const patch = extractStartPatch(req.body);
            if (Object.keys(patch).length > 0) {
                owoManager.saveConfig(accNum, patch);
            }
            const result = owoManager.start(accNum, req.client);
            if (result && result.ok === false) {
                return res.status(400).json({ success: false, error: result.error || 'Failed to start OwO farming' });
            }
            res.json({ success: true, ...owoManager.getStatus(accNum, req.client) });
        } catch (err) {
            res.status(400).json({ success: false, error: errorMessage(err, 'Failed to start OwO farming') });
        }
    });

    app.post('/api/farming/owo/stop', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const accNum = getAccountNumber(req);
        try {
            const result = owoManager.stop(accNum);
            if (result && result.ok === false) {
                return res.status(400).json({ success: false, error: result.error || 'Failed to stop OwO farming' });
            }
            res.json({ success: true, ...owoManager.getStatus(accNum, req.client) });
        } catch (err) {
            res.status(400).json({ success: false, error: errorMessage(err, 'Failed to stop OwO farming') });
        }
    });

    app.post('/api/farming/owo/pause', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const accNum = getAccountNumber(req);
        try {
            const result = owoManager.pause(accNum);
            if (result && result.ok === false) {
                return res.status(400).json({ success: false, error: result.error || 'Failed to pause OwO farming' });
            }
            res.json({ success: true, ...owoManager.getStatus(accNum, req.client) });
        } catch (err) {
            res.status(400).json({ success: false, error: errorMessage(err, 'Failed to pause OwO farming') });
        }
    });

    app.post('/api/farming/owo/resume', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const accNum = getAccountNumber(req);
        try {
            const result = owoManager.resume(accNum, req.client);
            if (result && result.ok === false) {
                return res.status(400).json({ success: false, error: result.error || 'Failed to resume OwO farming' });
            }
            res.json({ success: true, ...owoManager.getStatus(accNum, req.client) });
        } catch (err) {
            res.status(400).json({ success: false, error: errorMessage(err, 'Failed to resume OwO farming') });
        }
    });

    app.post('/api/farming/owo/skip-break', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const accNum = getAccountNumber(req);
        try {
            const result = owoManager.skipBreak(accNum);
            const skipped = Boolean(result === true || (result && result.ok !== false && result.skipped !== false));
            res.json({ success: true, skipped, ...owoManager.getStatus(accNum, req.client) });
        } catch (err) {
            res.status(400).json({ success: false, error: errorMessage(err, 'Failed to skip break') });
        }
    });

    app.post('/api/farming/owo/action', async (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const accNum = getAccountNumber(req);
        const action = typeof req.body?.action === 'string' ? req.body.action.trim().toLowerCase() : '';
        if (!OWO_ACTIONS.has(action)) {
            return res.status(400).json({
                success: false,
                error: `Invalid action '${action || ''}'. Allowed: ${Array.from(OWO_ACTIONS).join(', ')}`,
            });
        }
        try {
            const result = await owoManager.triggerAction(accNum, req.client, action);
            if (result && result.ok === false) {
                return res.status(400).json({ success: false, error: result.error || `Failed to trigger ${action}` });
            }
            const extra = result && typeof result.sent === 'string' ? { sent: result.sent } : {};
            res.json({ success: true, action, ...extra, ...owoManager.getStatus(accNum, req.client) });
        } catch (err) {
            res.status(400).json({ success: false, error: errorMessage(err, `Failed to trigger ${action}`) });
        }
    });
};
