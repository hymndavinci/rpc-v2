'use strict';

const realtimeHub = require('../utils/realtimeHub');
const sniperManager = require('../utils/sniperManager');
const { afkLogStore } = require('./afk.routes');
const {
    buildLatencyPayload,
    buildLiveSummaryPayload,
    buildAccountsOverview,
} = require('./home.routes');

const MAX_SSE_CLIENTS = 20;
const TELEMETRY_INTERVAL_MS = 3000;
const HEARTBEAT_INTERVAL_MS = 20000;

let activeSseClients = 0;

function registerEventsRoutes(app, ctx = {}) {
    app.get('/api/events', (req, res) => {
        if (activeSseClients >= MAX_SSE_CLIENTS) {
            return res.status(503).json({
                success: false,
                error: `Too many concurrent SSE connections (max ${MAX_SSE_CLIENTS}).`,
            });
        }

        activeSseClients += 1;

        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        if (typeof res.flushHeaders === 'function') {
            res.flushHeaders();
        }
        if (req.socket && typeof req.socket.setKeepAlive === 'function') {
            req.socket.setKeepAlive(true);
        }

        const clients = Array.isArray(ctx.clients) ? ctx.clients : [];
        const activeZeroIndex = typeof req.accountIndex === 'number' && req.accountIndex >= 0
            ? req.accountIndex
            : 0;
        const accNum = activeZeroIndex + 1;

        let closed = false;
        let telemetryTimer = null;
        let heartbeatTimer = null;
        let unsubscribe = () => {};

        function cleanup() {
            if (closed) return;
            closed = true;
            if (telemetryTimer) {
                clearInterval(telemetryTimer);
                telemetryTimer = null;
            }
            if (heartbeatTimer) {
                clearInterval(heartbeatTimer);
                heartbeatTimer = null;
            }
            try {
                unsubscribe();
            } catch { /* ignore unsubscribe errors */ }
            activeSseClients = Math.max(0, activeSseClients - 1);
        }

        function sendEvent(eventName, data) {
            if (closed || res.writableEnded || res.destroyed) {
                cleanup();
                return;
            }
            try {
                res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
            } catch {
                cleanup();
            }
        }

        function buildTelemetrySnapshot() {
            const client = clients[activeZeroIndex] || req.client || null;
            return {
                ts: Date.now(),
                activeAccount: activeZeroIndex,
                accountIndex: accNum,
                latency: buildLatencyPayload(client, accNum),
                liveSummary: buildLiveSummaryPayload(client, accNum, ctx),
                accounts: buildAccountsOverview(clients, activeZeroIndex, ctx),
            };
        }

        sendEvent('connected', {
            ok: true,
            activeAccount: activeZeroIndex,
            accountIndex: accNum,
            ts: Date.now(),
        });
        sendEvent('telemetry', buildTelemetrySnapshot());

        telemetryTimer = setInterval(() => {
            if (closed) return;
            sendEvent('telemetry', buildTelemetrySnapshot());
        }, TELEMETRY_INTERVAL_MS);
        if (typeof telemetryTimer.unref === 'function') telemetryTimer.unref();

        heartbeatTimer = setInterval(() => {
            if (closed || res.writableEnded || res.destroyed) {
                cleanup();
                return;
            }
            try {
                res.write(': ping\n\n');
            } catch {
                cleanup();
            }
        }, HEARTBEAT_INTERVAL_MS);
        if (typeof heartbeatTimer.unref === 'function') heartbeatTimer.unref();

        unsubscribe = realtimeHub.subscribe((event, payload) => {
            if (closed) return;
            if (event === 'afk-logs') {
                sendEvent('afk-logs', afkLogStore.get());
            } else if (event === 'snipe') {
                const targetAcc = Number(payload?.accountIndex);
                if (!targetAcc || targetAcc === accNum) {
                    const client = clients[activeZeroIndex] || req.client || null;
                    sendEvent('snipe', sniperManager.getPayload(accNum, client));
                }
            } else if (event === 'accounts') {
                sendEvent('accounts', {
                    activeAccount: activeZeroIndex,
                    accounts: buildAccountsOverview(clients, activeZeroIndex, ctx),
                });
            } else if (event === 'alert') {
                sendEvent('alert', payload);
            } else if (event === 'username-watch') {
                sendEvent('username-watch', payload);
            }
        });

        req.on('close', cleanup);
        res.on('close', cleanup);
        res.on('error', cleanup);
    });
}

registerEventsRoutes.getActiveSseClientCount = () => activeSseClients;
registerEventsRoutes.MAX_SSE_CLIENTS = MAX_SSE_CLIENTS;

module.exports = registerEventsRoutes;
