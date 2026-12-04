'use strict';

const sniperManager = require('../utils/sniperManager');
const { getRequestAccountIndex } = require('./home.routes');

function registerSniperRoutes(app) {
    app.get('/api/sniper', (req, res) => {
        const accNum = getRequestAccountIndex(req);
        const config = sniperManager.getConfig(accNum);
        const logs = sniperManager.getLogs(accNum);
        const stats = sniperManager.getStats(accNum);
        const guilds = sniperManager.getGuildList(req.client);

        res.json({
            success: true,
            config,
            logs,
            stats,
            guilds,
        });
    });

    app.post('/api/sniper/config', (req, res) => {
        try {
            const accNum = getRequestAccountIndex(req);
            const result = sniperManager.saveConfig(accNum, req.body || {});
            res.json({
                success: true,
                config: result.config,
                stats: result.stats,
            });
        } catch (err) {
            res.status(err.status || 400).json({
                success: false,
                error: err.message || 'Invalid sniper configuration.',
            });
        }
    });

    app.post('/api/sniper/webhook/test', async (req, res) => {
        try {
            const accNum = getRequestAccountIndex(req);
            const result = await sniperManager.sendTestWebhook(accNum);
            res.json({
                success: true,
                delivered: result.delivered,
                message: result.message,
                config: sniperManager.getConfig(accNum),
            });
        } catch (err) {
            res.status(500).json({
                success: false,
                error: err?.message || 'Could not send test message.',
            });
        }
    });

    app.post('/api/sniper/clear', (req, res) => {
        const accNum = getRequestAccountIndex(req);
        const { clearAll, id } = req.body || {};
        const result = sniperManager.clearLogs(accNum, {
            clearAll: Boolean(clearAll),
            id: id ? String(id) : null,
        });
        res.json({
            success: true,
            logs: result.logs,
            stats: result.stats,
        });
    });
}

module.exports = registerSniperRoutes;
