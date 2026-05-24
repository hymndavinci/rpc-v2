const fs = require('fs');
const path = require('path');

function getRequestAccountIndex(req) {
    const direct = Number(req.client?.accountIndex || req.client?._accountIndex);
    if (Number.isInteger(direct) && direct > 0) return direct;

    const cookieIndex = Number.parseInt(req.cookies?.active_account || '0', 10);
    return (Number.isInteger(cookieIndex) && cookieIndex >= 0 ? cookieIndex : 0) + 1;
}

module.exports = (app, ctx = {}) => {
    app.get('/', (req, res) => {
        if (!req.client.user) {
            return res.send('Bot is not ready yet. Please refresh in a moment.');
        }

        // Calculate initial uptime in seconds
        const uptimeSeconds = Math.floor(req.client.uptime / 1000);

        // Load persisted status data
        const statusManager = require('../commands/statusManager');
        const accountIndex = getRequestAccountIndex(req);
        const statusData = statusManager.loadData(accountIndex);

        // Use persisted data, falling back to defaults if necessary
        const status = statusData.status || 'online';
        const currentActivity = statusData.custom_status || '';
        const currentEmoji = statusData.emoji || '';

        res.render('index', {
            user: req.client.user,
            uptimeSeconds,
            status: status,
            currentActivity,
            currentEmoji,
            page: 'home',
            guildCount: req.client.guilds.cache.size,
            commandCount: req.client.commands ? req.client.commands.size : 0,
            latency: req.client.ws.ping
        });
    });

    app.get("/api/latency", (req, res) => {
        const uptimeMs = req.client.uptime || 0;
        const ping = req.client.ws.ping;
        const statusManager = require('../commands/statusManager');
        const accountIndex = getRequestAccountIndex(req);
        const statusData = statusManager.loadData(accountIndex);

        res.json({
            latency: typeof ping === 'number' ? ping : -1,
            uptime: Math.floor(uptimeMs / 1000),
            guilds: req.client.guilds.cache.size,
            commands: req.client.commands ? req.client.commands.size : 0,
            status: req.client.user ? (statusData.status || req.client.presence?.status || 'online') : 'offline',
            customStatus: statusData.custom_status || '',
            emoji: statusData.emoji || '',
            accountIndex,
            username: req.client.user?.tag || req.client.user?.username || null,
            connected: req.client.ws.status === 0
        });
    });

    app.post('/update-status', async (req, res) => {
        try {
            const { status, custom_status, emoji } = req.body;

            const statusManager = require('../commands/statusManager');
            const accountIndex = getRequestAccountIndex(req);
            statusManager.saveData({
                status: status,
                custom_status: custom_status,
                emoji: emoji
            }, accountIndex);

            // Trigger update via RPC Manager (which merges RPC + Status)
            const rpcManager = require('../commands/rpcManager');
            await rpcManager.setPresence(req.client, rpcManager.loadData(accountIndex), accountIndex);

            if (req.xhr || req.headers.accept && req.headers.accept.indexOf('json') > -1) {
                return res.json({ success: true, message: 'Status updated!', accountIndex, status, custom_status, emoji });
            }

            res.redirect('/');
        } catch (error) {
            console.error(error);
            res.redirect('/?error=' + encodeURIComponent(error.message));
        }
    });

    // --- API & Routes ---

    // Live Logs Endpoint
    app.get('/api/logs', (req, res) => {
        const logPath = path.join(__dirname, '..', 'data', 'afklog.json');
        if (fs.existsSync(logPath)) {
            const logs = JSON.parse(fs.readFileSync(logPath, 'utf8'));
            res.json(logs);
        } else {
            res.json([]);
        }
    });

};
