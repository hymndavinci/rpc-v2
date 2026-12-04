'use strict';

const path = require('path');
const crypto = require('crypto');
const { getStore } = require('./jsonStore');
const realtimeHub = require('./realtimeHub');

const ALERTS_FILE = path.join(__dirname, '..', 'data', 'alerts.json');
const MAX_RECENT_ALERTS = 30;
const MAX_COOLDOWN_ENTRIES = 500;
const MIN_COOLDOWN_SEC = 10;
const MAX_COOLDOWN_SEC = 3600;
const WEBHOOK_TIMEOUT_MS = 8000;

const ALLOWED_WEBHOOK_HOSTS = new Set([
    'discord.com',
    'discordapp.com',
    'canary.discord.com',
    'ptb.discord.com',
]);

// Strictly matches Discord webhook endpoints only (no credentials, no port, no query, no traversal).
const DISCORD_WEBHOOK_RE = /^https:\/\/((?:(?:canary|ptb)\.)?discord(?:app)?\.com)\/api\/webhooks\/(\d{1,25})\/([A-Za-z0-9_-]{6,200})$/;

const LEVEL_COLORS = Object.freeze({
    error: 0xdc2626,
    warn: 0xd97706,
    success: 0x16a34a,
    info: 0x2563eb,
});

function createDefaultConfig() {
    return {
        enabled: false,
        webhookUrl: '',
        useDefaultWebhook: true,
        notifyDisconnect: true,
        notifyReconnect: true,
        notifyStreamDrop: true,
        cooldownSec: 60,
        recentAlerts: [],
    };
}

function clampCooldown(value) {
    const num = Number.parseInt(String(value ?? 60), 10);
    if (!Number.isFinite(num)) return 60;
    return Math.min(MAX_COOLDOWN_SEC, Math.max(MIN_COOLDOWN_SEC, num));
}

function isValidDiscordWebhookUrl(rawUrl) {
    if (typeof rawUrl !== 'string') return false;
    const trimmed = rawUrl.trim();
    if (!trimmed) return false;
    if (!DISCORD_WEBHOOK_RE.test(trimmed)) return false;
    try {
        const parsed = new URL(trimmed);
        if (parsed.protocol !== 'https:') return false;
        if (!ALLOWED_WEBHOOK_HOSTS.has(parsed.hostname)) return false;
        if (parsed.port || parsed.username || parsed.password) return false;
        if (parsed.search || parsed.hash) return false;
        return DISCORD_WEBHOOK_RE.test(parsed.href);
    } catch {
        return false;
    }
}

function validateCustomWebhookUrl(rawUrl) {
    if (typeof rawUrl !== 'string') {
        const err = new Error('Webhook URL must be a string.');
        err.status = 400;
        throw err;
    }
    const trimmed = rawUrl.trim();
    if (trimmed === '') return '';
    if (!isValidDiscordWebhookUrl(trimmed)) {
        const err = new Error('Invalid Discord webhook URL. Only https://discord.com/api/webhooks/<id>/<token> (or discordapp/canary/ptb) URLs are allowed.');
        err.status = 400;
        throw err;
    }
    return trimmed;
}

function maskWebhookUrl(rawUrl) {
    if (typeof rawUrl !== 'string' || !rawUrl.trim()) return '';
    const match = DISCORD_WEBHOOK_RE.exec(rawUrl.trim());
    if (!match) return '';
    const [, host, id] = match;
    return `https://${host}/api/webhooks/${id}/...`;
}

function normalizeAlertEntry(entry) {
    if (!entry || typeof entry !== 'object') return null;
    const level = ['error', 'warn', 'info', 'success'].includes(entry.level) ? entry.level : 'info';
    const accountIndex = Number.isInteger(Number(entry.accountIndex)) && Number(entry.accountIndex) > 0
        ? Number(entry.accountIndex)
        : null;
    return {
        id: typeof entry.id === 'string' && entry.id ? entry.id : `${Date.now()}-${crypto.randomBytes(3).toString('hex')}`,
        ts: Number.isFinite(Number(entry.ts)) ? Number(entry.ts) : Date.now(),
        level,
        kind: typeof entry.kind === 'string' && entry.kind ? entry.kind : 'info',
        accountIndex,
        username: typeof entry.username === 'string' ? entry.username : (accountIndex ? `Account ${accountIndex}` : 'System'),
        title: typeof entry.title === 'string' ? entry.title : 'Alert',
        detail: typeof entry.detail === 'string' ? entry.detail : '',
    };
}

const store = getStore(ALERTS_FILE, {
    defaultValue: createDefaultConfig,
    indent: 2,
    debounceMs: 1000,
    normalize(raw) {
        const defaults = createDefaultConfig();
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return defaults;
        const webhookUrl = typeof raw.webhookUrl === 'string' && isValidDiscordWebhookUrl(raw.webhookUrl)
            ? raw.webhookUrl.trim()
            : '';
        const recentAlerts = Array.isArray(raw.recentAlerts)
            ? raw.recentAlerts.map(normalizeAlertEntry).filter(Boolean).slice(0, MAX_RECENT_ALERTS)
            : [];
        return {
            enabled: Boolean(raw.enabled),
            webhookUrl,
            useDefaultWebhook: raw.useDefaultWebhook !== undefined ? Boolean(raw.useDefaultWebhook) : true,
            notifyDisconnect: raw.notifyDisconnect !== undefined ? Boolean(raw.notifyDisconnect) : true,
            notifyReconnect: raw.notifyReconnect !== undefined ? Boolean(raw.notifyReconnect) : true,
            notifyStreamDrop: raw.notifyStreamDrop !== undefined ? Boolean(raw.notifyStreamDrop) : true,
            cooldownSec: clampCooldown(raw.cooldownSec),
            recentAlerts,
        };
    },
});

const cooldowns = new Map();

function pruneCooldowns(now) {
    if (cooldowns.size <= MAX_COOLDOWN_ENTRIES) return;
    const cutoff = now - MAX_COOLDOWN_SEC * 1000;
    for (const [key, ts] of cooldowns) {
        if (ts < cutoff) cooldowns.delete(key);
    }
    while (cooldowns.size > MAX_COOLDOWN_ENTRIES) {
        const oldestKey = cooldowns.keys().next().value;
        if (oldestKey === undefined) break;
        cooldowns.delete(oldestKey);
    }
}

function getEffectiveWebhookUrl(cfg) {
    if (cfg.webhookUrl && isValidDiscordWebhookUrl(cfg.webhookUrl)) {
        return cfg.webhookUrl;
    }
    if (cfg.useDefaultWebhook) {
        const envWebhook = typeof process.env.WEBHOOK === 'string' ? process.env.WEBHOOK.trim() : '';
        if (envWebhook && isValidDiscordWebhookUrl(envWebhook)) {
            return envWebhook;
        }
    }
    return '';
}

function getPublicConfig() {
    const cfg = store.get();
    return {
        enabled: Boolean(cfg.enabled),
        hasCustomWebhook: Boolean(cfg.webhookUrl),
        webhookPreview: maskWebhookUrl(cfg.webhookUrl),
        hasDefaultWebhook: Boolean(process.env.WEBHOOK && String(process.env.WEBHOOK).trim()),
        useDefaultWebhook: Boolean(cfg.useDefaultWebhook),
        notifyDisconnect: Boolean(cfg.notifyDisconnect),
        notifyReconnect: Boolean(cfg.notifyReconnect),
        notifyStreamDrop: Boolean(cfg.notifyStreamDrop),
        cooldownSec: clampCooldown(cfg.cooldownSec),
        recentAlerts: Array.isArray(cfg.recentAlerts) ? cfg.recentAlerts : [],
    };
}

function saveConfig(patch = {}) {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
        const err = new Error('Invalid alert configuration payload.');
        err.status = 400;
        throw err;
    }

    const current = store.get();
    const next = { ...current };

    if (patch.enabled !== undefined) next.enabled = Boolean(patch.enabled);
    if (patch.useDefaultWebhook !== undefined) next.useDefaultWebhook = Boolean(patch.useDefaultWebhook);
    if (patch.notifyDisconnect !== undefined) next.notifyDisconnect = Boolean(patch.notifyDisconnect);
    if (patch.notifyReconnect !== undefined) next.notifyReconnect = Boolean(patch.notifyReconnect);
    if (patch.notifyStreamDrop !== undefined) next.notifyStreamDrop = Boolean(patch.notifyStreamDrop);
    if (patch.cooldownSec !== undefined) next.cooldownSec = clampCooldown(patch.cooldownSec);

    if (patch.webhookUrl !== undefined && patch.webhookUrl !== '__keep__') {
        next.webhookUrl = validateCustomWebhookUrl(patch.webhookUrl);
    }

    store.set(next);
    store.flush();
    return getPublicConfig();
}

function clearRecentAlerts() {
    store.update((draft) => {
        draft.recentAlerts = [];
    });
    store.flush();
    return getPublicConfig();
}

async function postDiscordWebhook(webhookUrl, entry) {
    if (!isValidDiscordWebhookUrl(webhookUrl)) {
        return { delivered: false, error: 'Invalid Discord webhook URL.' };
    }
    const levelLabel = String(entry.level || 'info').toUpperCase();
    const color = LEVEL_COLORS[entry.level] ?? LEVEL_COLORS.info;
    const fields = [
        {
            name: 'Account',
            value: entry.accountIndex ? `#${entry.accountIndex} (${entry.username})` : String(entry.username || 'System'),
            inline: true,
        },
        {
            name: 'Event',
            value: String(entry.kind || 'info'),
            inline: true,
        },
    ];

    const body = {
        username: 'bunnyjellycat Alerts',
        embeds: [
            {
                title: `[${levelLabel}] ${entry.title}`,
                description: entry.detail || 'No additional detail provided.',
                color,
                fields,
                timestamp: new Date(entry.ts).toISOString(),
            },
        ],
    };

    try {
        const response = await fetch(webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
            signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
        });
        if (!response.ok) {
            return { delivered: false, error: `Discord returned HTTP ${response.status}` };
        }
        return { delivered: true };
    } catch (err) {
        return { delivered: false, error: err?.message || 'Network request failed' };
    }
}

async function recordAndNotify({
    level = 'info',
    kind = 'info',
    accountIndex = null,
    username = '',
    title = 'Alert',
    detail = '',
    bypassCooldown = false,
} = {}) {
    try {
        const cfg = store.peek();
        const now = Date.now();
        const normalizedAccount = Number.isInteger(Number(accountIndex)) && Number(accountIndex) > 0
            ? Number(accountIndex)
            : null;
        const cooldownKey = `${String(kind)}:${normalizedAccount ?? 'global'}`;
        const cooldownMs = clampCooldown(cfg.cooldownSec) * 1000;

        if (!bypassCooldown) {
            const lastTs = cooldowns.get(cooldownKey) || 0;
            if (now - lastTs < cooldownMs) {
                return { recorded: false, delivered: false, skipped: true };
            }
            cooldowns.set(cooldownKey, now);
            pruneCooldowns(now);
        }

        const entry = normalizeAlertEntry({
            id: `${now}-${crypto.randomBytes(3).toString('hex')}`,
            ts: now,
            level,
            kind,
            accountIndex: normalizedAccount,
            username: username || (normalizedAccount ? `Account ${normalizedAccount}` : 'System'),
            title: String(title || 'Alert').slice(0, 140),
            detail: String(detail || '').slice(0, 500),
        });

        store.update((draft) => {
            if (!Array.isArray(draft.recentAlerts)) draft.recentAlerts = [];
            draft.recentAlerts.unshift(entry);
            if (draft.recentAlerts.length > MAX_RECENT_ALERTS) {
                draft.recentAlerts.splice(MAX_RECENT_ALERTS);
            }
        });

        realtimeHub.publish('alert', entry);
        realtimeHub.publish('accounts', { accountIndex: entry.accountIndex });

        const effectiveWebhook = getEffectiveWebhookUrl(cfg);
        if ((cfg.enabled || bypassCooldown) && effectiveWebhook) {
            const delivery = await postDiscordWebhook(effectiveWebhook, entry);
            return {
                recorded: true,
                delivered: delivery.delivered,
                error: delivery.error,
                entry,
            };
        }

        return {
            recorded: true,
            delivered: false,
            noWebhook: !effectiveWebhook,
            entry,
        };
    } catch (err) {
        console.error('[alertManager] recordAndNotify error:', err?.message || err);
        return { recorded: false, delivered: false, error: err?.message || 'Unknown error' };
    }
}

async function sendTestAlert() {
    const result = await recordAndNotify({
        level: 'info',
        kind: 'test',
        accountIndex: null,
        username: 'Dashboard',
        title: 'Test Alert',
        detail: 'Verification alert triggered from the bunnyjellycat dashboard.',
        bypassCooldown: true,
    });
    store.flush();

    let message = 'Alert recorded locally.';
    if (result.delivered) {
        message = 'Test alert delivered to Discord webhook.';
    } else if (result.noWebhook) {
        message = 'Alert recorded locally, but no valid Discord webhook URL is configured.';
    } else if (result.error) {
        message = `Alert recorded locally, but webhook delivery failed (${result.error}).`;
    }

    return {
        delivered: Boolean(result.delivered),
        message,
        entry: result.entry || null,
        config: getPublicConfig(),
    };
}

function notifyStreamDrop(accountIndex, client, reason) {
    try {
        const cfg = store.peek();
        if (!cfg.notifyStreamDrop) return;
        const accNum = Number.isInteger(Number(accountIndex)) && Number(accountIndex) > 0
            ? Number(accountIndex)
            : 1;
        const username = client?.user?.tag || client?.user?.username || `Account ${accNum}`;
        void recordAndNotify({
            level: 'warn',
            kind: 'stream_drop',
            accountIndex: accNum,
            username,
            title: 'Stream Session Interrupted',
            detail: String(reason || 'Stream ended unexpectedly.').slice(0, 400),
        });
    } catch {
        // Never disrupt streaming lifecycle
    }
}

function attachClient(client, index) {
    if (!client || typeof client.on !== 'function' || client._bjcAlertsAttached) return;
    client._bjcAlertsAttached = true;

    const accNum = Number.isInteger(Number(index)) && Number(index) > 0 ? Number(index) : 1;
    let wasDisconnected = false;

    const resolveUsername = () => client.user?.tag || client.user?.username || `Account ${accNum}`;

    client.on('shardDisconnect', (event, shardId) => {
        wasDisconnected = true;
        realtimeHub.publish('accounts', { accountIndex: accNum });
        const cfg = store.peek();
        if (!cfg.notifyDisconnect) return;
        const code = event?.code ?? 'unknown';
        const reason = event?.reason ? ` — ${event.reason}` : '';
        void recordAndNotify({
            level: 'warn',
            kind: 'disconnect',
            accountIndex: accNum,
            username: resolveUsername(),
            title: 'Account Disconnected',
            detail: `Shard ${shardId ?? 0} disconnected (code ${code}${reason}).`,
        });
    });

    client.on('shardResume', (shardId, replayedEvents) => {
        realtimeHub.publish('accounts', { accountIndex: accNum });
        if (!wasDisconnected) return;
        wasDisconnected = false;
        const cfg = store.peek();
        if (!cfg.notifyReconnect) return;
        const replayed = Number.isFinite(Number(replayedEvents)) ? Number(replayedEvents) : 0;
        void recordAndNotify({
            level: 'success',
            kind: 'reconnect',
            accountIndex: accNum,
            username: resolveUsername(),
            title: 'Account Reconnected',
            detail: `Shard ${shardId ?? 0} resumed (${replayed} replayed events).`,
        });
    });

    client.on('ready', () => {
        realtimeHub.publish('accounts', { accountIndex: accNum });
        if (!wasDisconnected) return;
        wasDisconnected = false;
        const cfg = store.peek();
        if (!cfg.notifyReconnect) return;
        void recordAndNotify({
            level: 'success',
            kind: 'reconnect',
            accountIndex: accNum,
            username: resolveUsername(),
            title: 'Account Reconnected',
            detail: 'Client re-established ready gateway session.',
        });
    });

    client.on('invalidated', () => {
        wasDisconnected = true;
        realtimeHub.publish('accounts', { accountIndex: accNum });
        const cfg = store.peek();
        if (!cfg.notifyDisconnect) return;
        void recordAndNotify({
            level: 'error',
            kind: 'invalidated',
            accountIndex: accNum,
            username: resolveUsername(),
            title: 'Session Invalidated',
            detail: 'Discord invalidated this gateway session. Token verification or restart may be required.',
        });
    });
}

module.exports = {
    getPublicConfig,
    saveConfig,
    clearRecentAlerts,
    recordAndNotify,
    sendTestAlert,
    notifyStreamDrop,
    attachClient,
    isValidDiscordWebhookUrl,
    validateCustomWebhookUrl,
    maskWebhookUrl,
};
