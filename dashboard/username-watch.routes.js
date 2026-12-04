'use strict';

const usernameWatchManager = require('../utils/usernameWatchManager');
const { getRequestAccountIndex } = require('./home.routes');

function registerUsernameWatchRoutes(app, ctx = {}) {
    const clients = Array.isArray(ctx.clients) ? ctx.clients : [];

    app.get('/api/username-watch', (_req, res) => {
        res.json({
            success: true,
            ...usernameWatchManager.getSnapshot(),
        });
    });

    app.post('/api/username-watch/generate', (req, res) => {
        try {
            const { count, length, charset, mode } = req.body || {};
            const { generated, snapshot } = usernameWatchManager.generateBatch({
                count,
                length,
                charset,
                mode,
            });
            res.json({
                success: true,
                generated,
                ...snapshot,
            });
        } catch (err) {
            res.status(err.status || 400).json({
                success: false,
                error: err.message || 'Failed to generate username batch.',
            });
        }
    });

    app.post('/api/username-watch/add', (req, res) => {
        try {
            const raw = req.body?.usernames ?? '';
            const { added, invalid, snapshot } = usernameWatchManager.addManualNames(raw);
            res.json({
                success: true,
                added,
                invalid,
                ...snapshot,
            });
        } catch (err) {
            res.status(err.status || 400).json({
                success: false,
                error: err.message || 'Failed to add usernames.',
            });
        }
    });

    app.post('/api/username-watch/check-one', async (req, res) => {
        try {
            const activeIdx = Number.isInteger(req.accountIndex) && req.accountIndex >= 0
                ? req.accountIndex
                : 0;
            const client = clients[activeIdx] || req.client || null;
            const accNum = getRequestAccountIndex(req);
            const result = await usernameWatchManager.checkOneNow(
                req.body?.username,
                client,
                accNum
            );
            res.json({
                success: true,
                outcome: result.outcome,
                username: result.username,
                message: result.message,
                ...result.snapshot,
            });
        } catch (err) {
            res.status(err.status || 400).json({
                success: false,
                error: err.message || 'Failed to check username.',
            });
        }
    });

    app.post('/api/username-watch/config', (req, res) => {
        try {
            const { delayMs, notifyWebhook, cooldownEvery, cooldownMinutes } = req.body || {};
            const snapshot = usernameWatchManager.updateConfig({
                delayMs,
                notifyWebhook,
                cooldownEvery,
                cooldownMinutes,
            });
            res.json({
                success: true,
                ...snapshot,
            });
        } catch (err) {
            res.status(err.status || 400).json({
                success: false,
                error: err.message || 'Failed to update watcher config.',
            });
        }
    });

    app.post('/api/username-watch/start', (req, res) => {
        try {
            const activeIdx = Number.isInteger(req.accountIndex) && req.accountIndex >= 0
                ? req.accountIndex
                : 0;
            const accNum = getRequestAccountIndex(req);
            const getClientFn = () => clients[activeIdx] || null;
            const snapshot = usernameWatchManager.start(getClientFn, accNum);
            res.json({
                success: true,
                ...snapshot,
            });
        } catch (err) {
            res.status(err.status || 400).json({
                success: false,
                error: err.message || 'Failed to start username watcher.',
            });
        }
    });

    app.post('/api/username-watch/stop', (_req, res) => {
        const snapshot = usernameWatchManager.stop('Paused by operator.');
        res.json({
            success: true,
            ...snapshot,
        });
    });

    app.post('/api/username-watch/clear', (req, res) => {
        try {
            const target = req.body?.target ?? 'queue';
            const snapshot = usernameWatchManager.clear(target);
            res.json({
                success: true,
                ...snapshot,
            });
        } catch (err) {
            res.status(err.status || 400).json({
                success: false,
                error: err.message || 'Failed to clear username watcher data.',
            });
        }
    });

    app.get('/api/username-watch/export', (req, res) => {
        try {
            const type = String(req.query?.type || 'available').toLowerCase();
            if (type !== 'available' && type !== 'queue') {
                return res.status(400).json({
                    success: false,
                    error: 'Invalid export type. Expected "available" or "queue".',
                });
            }
            const content = usernameWatchManager.exportText(type);
            res.setHeader('Content-Type', 'text/plain; charset=utf-8');
            res.setHeader('Content-Disposition', `attachment; filename="bunnyjellycat-usernames-${type}.txt"`);
            return res.send(content);
        } catch (err) {
            return res.status(err.status || 400).json({
                success: false,
                error: err.message || 'Failed to export usernames.',
            });
        }
    });
}

module.exports = registerUsernameWatchRoutes;
