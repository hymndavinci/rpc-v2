'use strict';

const path = require('path');
const crypto = require('crypto');
const { getStore } = require('./jsonStore');
const realtimeHub = require('./realtimeHub');
const alertManager = require('./alertManager');

const DATA_DIR = path.join(__dirname, '..', 'data');
const MAX_CACHE_ENTRIES = 1500;
const GHOST_PING_WINDOW_MS = 5 * 60 * 1000;
const MIN_MAX_LOGS = 10;
const MAX_MAX_LOGS = 500;
const MAX_FILTER_IDS = 200;
const WEBHOOK_TIMEOUT_MS = 8000;
const WEBHOOK_FLUSH_MS = 1500;
const WEBHOOK_BATCH_GAP_MS = 1100;
const WEBHOOK_MAX_EMBEDS = 10;
const WEBHOOK_MAX_BATCH_CHARS = 5200;
const WEBHOOK_MAX_QUEUE = 50;

// Per-account outbound webhook queue (coalesces bursts into batched embeds).
const webhookQueues = new Map();

// Per-account bounded in-memory message ring cache (FIFO eviction at 1500 entries).
const messageCaches = new Map();

function normalizeAccNum(accountIndex) {
    const num = Number.parseInt(String(accountIndex ?? 1), 10);
    return Number.isInteger(num) && num > 0 ? num : 1;
}

function createDefaultConfig() {
    return {
        enabled: false,
        trackDeletes: true,
        trackEdits: true,
        trackGhostPings: true,
        trackDms: true,
        trackGuilds: true,
        ignoreBots: true,
        ignoreSelf: true,
        guildIds: [],
        channelIds: [],
        maxLogs: 100,
        webhookEnabled: false,
        webhookUrl: '',
        useDefaultWebhook: false,
    };
}

function clampMaxLogs(value) {
    const num = Number.parseInt(String(value ?? 100), 10);
    if (!Number.isFinite(num)) return 100;
    return Math.min(MAX_MAX_LOGS, Math.max(MIN_MAX_LOGS, num));
}

function normalizeIdList(input) {
    const rawItems = Array.isArray(input)
        ? input
        : (typeof input === 'string' ? input.split(/[\s,]+/) : []);
    const seen = new Set();
    const out = [];
    for (const item of rawItems) {
        const trimmed = String(item ?? '').trim();
        if (!trimmed || !/^\d{5,25}$/.test(trimmed)) continue;
        if (seen.has(trimmed)) continue;
        seen.add(trimmed);
        out.push(trimmed);
        if (out.length >= MAX_FILTER_IDS) break;
    }
    return out;
}

function getConfigStore(accountIndex) {
    const accNum = normalizeAccNum(accountIndex);
    const filePath = path.join(DATA_DIR, `sniper_${accNum}.json`);
    return getStore(filePath, {
        defaultValue: createDefaultConfig,
        indent: 2,
        debounceMs: 1000,
        normalize(raw) {
            const defaults = createDefaultConfig();
            if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return defaults;
            return {
                enabled: Boolean(raw.enabled),
                trackDeletes: raw.trackDeletes !== undefined ? Boolean(raw.trackDeletes) : true,
                trackEdits: raw.trackEdits !== undefined ? Boolean(raw.trackEdits) : true,
                trackGhostPings: raw.trackGhostPings !== undefined ? Boolean(raw.trackGhostPings) : true,
                trackDms: raw.trackDms !== undefined ? Boolean(raw.trackDms) : true,
                trackGuilds: raw.trackGuilds !== undefined ? Boolean(raw.trackGuilds) : true,
                ignoreBots: raw.ignoreBots !== undefined ? Boolean(raw.ignoreBots) : true,
                ignoreSelf: raw.ignoreSelf !== undefined ? Boolean(raw.ignoreSelf) : true,
                guildIds: normalizeIdList(raw.guildIds),
                channelIds: normalizeIdList(raw.channelIds),
                maxLogs: clampMaxLogs(raw.maxLogs),
                webhookEnabled: Boolean(raw.webhookEnabled),
                webhookUrl: typeof raw.webhookUrl === 'string' && alertManager.isValidDiscordWebhookUrl(raw.webhookUrl)
                    ? raw.webhookUrl.trim()
                    : '',
                useDefaultWebhook: Boolean(raw.useDefaultWebhook),
            };
        },
    });
}

function getLogsStore(accountIndex) {
    const accNum = normalizeAccNum(accountIndex);
    const filePath = path.join(DATA_DIR, `sniper_logs_${accNum}.json`);
    return getStore(filePath, {
        defaultValue: () => [],
        indent: 2,
        debounceMs: 1000,
        normalize(raw) {
            return Array.isArray(raw) ? raw : [];
        },
    });
}

function getCache(accountIndex) {
    const accNum = normalizeAccNum(accountIndex);
    let cache = messageCaches.get(accNum);
    if (!cache) {
        cache = new Map();
        messageCaches.set(accNum, cache);
    }
    return cache;
}

function matchesScope(cfg, { isDm, guildId, channelId }) {
    if (!cfg || !cfg.enabled) return false;
    if (isDm) {
        if (!cfg.trackDms) return false;
    } else {
        if (!cfg.trackGuilds) return false;
        if (Array.isArray(cfg.guildIds) && cfg.guildIds.length > 0) {
            if (!guildId || !cfg.guildIds.includes(String(guildId))) return false;
        }
    }
    if (Array.isArray(cfg.channelIds) && cfg.channelIds.length > 0) {
        if (!channelId || !cfg.channelIds.includes(String(channelId))) return false;
    }
    return true;
}

function pruneCacheByConfig(accountIndex, cfg) {
    const accNum = normalizeAccNum(accountIndex);
    const cache = messageCaches.get(accNum);
    if (!cache || cache.size === 0) return;
    if (!cfg || !cfg.enabled) {
        cache.clear();
        return;
    }
    for (const [key, cached] of cache.entries()) {
        if (!cached || !matchesScope(cfg, cached)) {
            cache.delete(key);
        }
    }
}

function clearCache(accountIndex) {
    const accNum = normalizeAccNum(accountIndex);
    const cache = messageCaches.get(accNum);
    if (cache) cache.clear();
}

function setRingCacheEntry(cache, key, value) {
    if (cache.has(key)) {
        cache.delete(key);
    } else if (cache.size >= MAX_CACHE_ENTRIES) {
        const oldestKey = cache.keys().next().value;
        if (oldestKey !== undefined) cache.delete(oldestKey);
    }
    cache.set(key, value);
}

// Never expose the raw webhook URL (it contains a secret token) to API consumers.
function toPublicConfig(cfg) {
    const { webhookUrl, ...rest } = cfg || createDefaultConfig();
    return {
        ...rest,
        hasCustomWebhook: Boolean(webhookUrl),
        webhookPreview: alertManager.maskWebhookUrl(webhookUrl),
        hasDefaultWebhook: Boolean(
            typeof process.env.WEBHOOK === 'string'
            && alertManager.isValidDiscordWebhookUrl(process.env.WEBHOOK),
        ),
    };
}

function getConfig(accountIndex) {
    return toPublicConfig(getConfigStore(accountIndex).get());
}

function getLogs(accountIndex) {
    return getLogsStore(accountIndex).get();
}

function getStats(accountIndex) {
    const accNum = normalizeAccNum(accountIndex);
    const logs = getLogsStore(accNum).peek();
    let deletes = 0;
    let edits = 0;
    let ghostPings = 0;
    if (Array.isArray(logs)) {
        for (const item of logs) {
            if (!item) continue;
            if (item.kind === 'delete') deletes += 1;
            else if (item.kind === 'edit') edits += 1;
            else if (item.kind === 'ghost_ping') ghostPings += 1;
        }
    }
    const cache = messageCaches.get(accNum);
    return {
        total: Array.isArray(logs) ? logs.length : 0,
        deletes,
        edits,
        ghostPings,
        cachedMessages: cache ? cache.size : 0,
    };
}

function getGuildList(client) {
    try {
        const values = client?.guilds?.cache?.values?.();
        if (!values) return [];
        return Array.from(values)
            .map((g) => ({
                id: String(g.id),
                name: String(g.name || g.id),
            }))
            .sort((a, b) => a.name.localeCompare(b.name));
    } catch {
        return [];
    }
}

function getPayload(accountIndex, client = null) {
    const accNum = normalizeAccNum(accountIndex);
    return {
        config: getConfig(accNum),
        logs: getLogs(accNum),
        stats: getStats(accNum),
        ...(client ? { guilds: getGuildList(client) } : {}),
    };
}

function saveConfig(accountIndex, patch = {}) {
    const accNum = normalizeAccNum(accountIndex);
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) {
        const err = new Error('Invalid sniper configuration payload.');
        err.status = 400;
        throw err;
    }

    const cfgStore = getConfigStore(accNum);
    const current = cfgStore.get();
    const next = { ...current };

    if (patch.enabled !== undefined) next.enabled = Boolean(patch.enabled);
    if (patch.trackDeletes !== undefined) next.trackDeletes = Boolean(patch.trackDeletes);
    if (patch.trackEdits !== undefined) next.trackEdits = Boolean(patch.trackEdits);
    if (patch.trackGhostPings !== undefined) next.trackGhostPings = Boolean(patch.trackGhostPings);
    if (patch.trackDms !== undefined) next.trackDms = Boolean(patch.trackDms);
    if (patch.trackGuilds !== undefined) next.trackGuilds = Boolean(patch.trackGuilds);
    if (patch.ignoreBots !== undefined) next.ignoreBots = Boolean(patch.ignoreBots);
    if (patch.ignoreSelf !== undefined) next.ignoreSelf = Boolean(patch.ignoreSelf);
    if (patch.guildIds !== undefined) next.guildIds = normalizeIdList(patch.guildIds);
    if (patch.channelIds !== undefined) next.channelIds = normalizeIdList(patch.channelIds);
    if (patch.maxLogs !== undefined) next.maxLogs = clampMaxLogs(patch.maxLogs);
    if (patch.webhookEnabled !== undefined) next.webhookEnabled = Boolean(patch.webhookEnabled);
    if (patch.useDefaultWebhook !== undefined) next.useDefaultWebhook = Boolean(patch.useDefaultWebhook);
    if (patch.webhookUrl !== undefined && patch.webhookUrl !== '__keep__') {
        next.webhookUrl = alertManager.validateCustomWebhookUrl(patch.webhookUrl);
    }

    const saved = cfgStore.set(next);
    cfgStore.flush();

    pruneCacheByConfig(accNum, saved);

    const logsStore = getLogsStore(accNum);
    const existingLogs = logsStore.peek();
    if (Array.isArray(existingLogs) && existingLogs.length > saved.maxLogs) {
        logsStore.update((list) => {
            if (list.length > saved.maxLogs) list.splice(saved.maxLogs);
        });
        logsStore.flush();
    }

    realtimeHub.publish('accounts', { accountIndex: accNum });
    realtimeHub.publish('snipe', { accountIndex: accNum });

    return {
        config: toPublicConfig(saved),
        stats: getStats(accNum),
    };
}

function clearLogs(accountIndex, { clearAll = false, id = null } = {}) {
    const accNum = normalizeAccNum(accountIndex);
    const logsStore = getLogsStore(accNum);

    if (clearAll) {
        logsStore.set([]);
        logsStore.flush();
    } else if (id) {
        const targetId = String(id);
        logsStore.update((list) => {
            const idx = list.findIndex((entry) => entry && String(entry.id) === targetId);
            if (idx >= 0) list.splice(idx, 1);
        });
        logsStore.flush();
    }

    realtimeHub.publish('snipe', { accountIndex: accNum });

    return {
        logs: logsStore.get(),
        stats: getStats(accNum),
    };
}

function buildAuthorAvatar(author) {
    if (!author || !author.id || !author.avatar) return null;
    const avatar = String(author.avatar);
    const ext = avatar.startsWith('a_') ? 'gif' : 'png';
    return `https://cdn.discordapp.com/avatars/${author.id}/${avatar}.${ext}?size=64`;
}

function buildAuthorName(author) {
    if (!author) return 'Unknown';
    const username = author.username || author.global_name || 'Unknown';
    if (author.discriminator && author.discriminator !== '0') {
        return `${username}#${author.discriminator}`;
    }
    return String(username);
}

function extractAttachments(rawAttachments) {
    if (!Array.isArray(rawAttachments) || rawAttachments.length === 0) return [];
    const out = [];
    for (const att of rawAttachments) {
        if (!att || typeof att !== 'object') continue;
        const url = typeof att.url === 'string' && att.url
            ? att.url
            : (typeof att.proxy_url === 'string' ? att.proxy_url : '');
        if (!url) continue;
        out.push({
            name: String(att.filename || att.name || 'attachment').slice(0, 120),
            url,
        });
        if (out.length >= 10) break;
    }
    return out;
}

function detectMentionsMe(raw, selfId) {
    if (!selfId) return false;
    const idStr = String(selfId);
    if (Array.isArray(raw.mentions) && raw.mentions.some((m) => m && String(m.id) === idStr)) {
        return true;
    }
    if (typeof raw.content === 'string' && raw.content) {
        if (raw.content.includes(`<@${idStr}>`) || raw.content.includes(`<@!${idStr}>`)) {
            return true;
        }
    }
    return false;
}

function resolveGuildAndChannel(client, cached) {
    if (cached.isDm) {
        return {
            guild: 'Direct Message',
            channel: 'DM',
            link: `https://discord.com/channels/@me/${cached.channelId}/${cached.messageId}`,
        };
    }

    let guildObj = null;
    try {
        guildObj = client?.guilds?.cache?.get(cached.guildId) || null;
    } catch {
        guildObj = null;
    }

    let channelObj = null;
    try {
        channelObj = client?.channels?.cache?.get(cached.channelId)
            || guildObj?.channels?.cache?.get(cached.channelId)
            || null;
    } catch {
        channelObj = null;
    }

    return {
        guild: guildObj?.name ? String(guildObj.name) : `Guild ${cached.guildId}`,
        channel: channelObj?.name ? String(channelObj.name) : String(cached.channelId),
        link: `https://discord.com/channels/${cached.guildId}/${cached.channelId}/${cached.messageId}`,
    };
}

function buildSnipeEntry(client, cached, kind, extra = {}) {
    const loc = resolveGuildAndChannel(client, cached);
    const now = Date.now();
    return {
        id: `${now}-${crypto.randomBytes(4).toString('hex')}`,
        kind,
        messageId: cached.messageId,
        authorId: cached.authorId,
        author: cached.author,
        authorAvatar: cached.authorAvatar,
        channelId: cached.channelId,
        channel: loc.channel,
        guildId: cached.guildId,
        guild: loc.guild,
        isDm: cached.isDm,
        content: extra.content !== undefined ? extra.content : cached.content,
        beforeContent: extra.beforeContent !== undefined ? extra.beforeContent : '',
        afterContent: extra.afterContent !== undefined ? extra.afterContent : '',
        attachments: Array.isArray(extra.attachments) ? extra.attachments : cached.attachments,
        createdAt: cached.createdAt,
        capturedAt: new Date(now).toISOString(),
        link: loc.link,
    };
}

function appendSnipeEntries(accountIndex, entries) {
    if (!Array.isArray(entries) || entries.length === 0) return;
    const accNum = normalizeAccNum(accountIndex);
    const cfg = getConfigStore(accNum).peek();
    const maxLogs = clampMaxLogs(cfg?.maxLogs);
    const logsStore = getLogsStore(accNum);

    logsStore.update((list) => {
        for (let i = entries.length - 1; i >= 0; i -= 1) {
            list.unshift(entries[i]);
        }
        if (list.length > maxLogs) {
            list.splice(maxLogs);
        }
    });

    realtimeHub.publish('snipe', { accountIndex: accNum });
    enqueueSnipeWebhook(accNum, entries);
}

function getEffectiveWebhookUrl(cfg) {
    if (cfg && cfg.webhookUrl && alertManager.isValidDiscordWebhookUrl(cfg.webhookUrl)) {
        return cfg.webhookUrl;
    }
    if (cfg && cfg.useDefaultWebhook) {
        const envWebhook = typeof process.env.WEBHOOK === 'string' ? process.env.WEBHOOK.trim() : '';
        if (envWebhook && alertManager.isValidDiscordWebhookUrl(envWebhook)) return envWebhook;
    }
    return '';
}

function clipText(value, max) {
    const text = String(value ?? '');
    return text.length > max ? `${text.slice(0, Math.max(0, max - 1))}…` : text;
}

function isHttpsUrl(value) {
    return typeof value === 'string' && /^https:\/\//i.test(value);
}

const SNIPE_EMBED_META = {
    delete: { label: 'Deleted message', color: 0xdc2626 },
    edit: { label: 'Edited message', color: 0xd97706 },
    ghost_ping: { label: 'Ghost ping', color: 0x2563eb },
};

function buildSnipeEmbed(entry) {
    const meta = SNIPE_EMBED_META[entry.kind] || SNIPE_EMBED_META.delete;
    const where = entry.isDm ? 'DM' : `#${entry.channel}`;
    const embed = {
        title: meta.label,
        color: meta.color,
        author: {
            name: clipText(entry.author || 'Unknown', 80),
            ...(isHttpsUrl(entry.authorAvatar) ? { icon_url: entry.authorAvatar } : {}),
        },
        footer: { text: clipText(`${entry.guild} • ${where}`, 200) },
        timestamp: entry.capturedAt,
    };
    if (isHttpsUrl(entry.link)) embed.url = entry.link;

    const fields = [];
    if (entry.kind === 'edit') {
        fields.push({ name: 'Before', value: clipText(entry.beforeContent || '(empty)', 900) });
        fields.push({ name: 'After', value: clipText(entry.afterContent || '(empty)', 900) });
    } else {
        embed.description = clipText(entry.content || '(no text content)', 1500);
    }

    const files = Array.isArray(entry.attachments)
        ? entry.attachments.filter((a) => a && isHttpsUrl(a.url)).slice(0, 5)
        : [];
    if (files.length > 0) {
        const lines = files.map((a) => `[${clipText(a.name || 'file', 60)}](${a.url})`);
        fields.push({ name: 'Attachments', value: clipText(lines.join('\n'), 900) });
    }
    if (fields.length > 0) embed.fields = fields;
    return embed;
}

async function postSniperWebhook(webhookUrl, embeds, attempt = 0) {
    try {
        const response = await fetch(webhookUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                username: 'bunnyjellycat Sniper',
                allowed_mentions: { parse: [] },
                embeds,
            }),
            signal: AbortSignal.timeout(WEBHOOK_TIMEOUT_MS),
        });
        if (response.status === 429 && attempt === 0) {
            let waitMs = 2000;
            try {
                const body = await response.json();
                const sec = Number(body?.retry_after);
                if (Number.isFinite(sec)) waitMs = Math.min(10000, Math.ceil(sec * 1000) + 250);
            } catch { /* keep default wait */ }
            await new Promise((resolve) => setTimeout(resolve, waitMs));
            return postSniperWebhook(webhookUrl, embeds, 1);
        }
        if (!response.ok) {
            return { delivered: false, error: `Discord returned HTTP ${response.status}` };
        }
        return { delivered: true };
    } catch (err) {
        return { delivered: false, error: err?.message || 'Network request failed' };
    }
}

async function flushSnipeWebhook(accNum) {
    const queue = webhookQueues.get(accNum);
    if (!queue) return;
    queue.timer = null;
    if (queue.flushing) {
        queue.timer = setTimeout(() => { void flushSnipeWebhook(accNum); }, WEBHOOK_FLUSH_MS);
        if (typeof queue.timer.unref === 'function') queue.timer.unref();
        return;
    }
    queue.flushing = true;
    try {
        while (queue.items.length > 0) {
            const cfg = getConfigStore(accNum).peek();
            const url = cfg && cfg.webhookEnabled ? getEffectiveWebhookUrl(cfg) : '';
            if (!url) {
                queue.items.length = 0;
                break;
            }

            const batch = [];
            let chars = 0;
            while (queue.items.length > 0 && batch.length < WEBHOOK_MAX_EMBEDS) {
                const next = queue.items[0];
                if (batch.length > 0 && chars + next.size > WEBHOOK_MAX_BATCH_CHARS) break;
                batch.push(queue.items.shift().embed);
                chars += next.size;
            }

            const result = await postSniperWebhook(url, batch);
            if (!result.delivered) {
                console.warn(`[sniperManager] webhook delivery failed (account ${accNum}): ${result.error}`);
            }
            if (queue.items.length > 0) {
                await new Promise((resolve) => setTimeout(resolve, WEBHOOK_BATCH_GAP_MS));
            }
        }
    } catch (err) {
        console.error('[sniperManager] webhook flush error:', err?.message || err);
    } finally {
        queue.flushing = false;
    }
}

function enqueueSnipeWebhook(accNum, entries) {
    try {
        const cfg = getConfigStore(accNum).peek();
        if (!cfg || !cfg.webhookEnabled || !getEffectiveWebhookUrl(cfg)) return;

        let queue = webhookQueues.get(accNum);
        if (!queue) {
            queue = { items: [], timer: null, flushing: false };
            webhookQueues.set(accNum, queue);
        }
        for (const entry of entries) {
            const embed = buildSnipeEmbed(entry);
            queue.items.push({ embed, size: JSON.stringify(embed).length });
        }
        if (queue.items.length > WEBHOOK_MAX_QUEUE) {
            queue.items.splice(0, queue.items.length - WEBHOOK_MAX_QUEUE);
        }
        if (!queue.timer && !queue.flushing) {
            queue.timer = setTimeout(() => { void flushSnipeWebhook(accNum); }, WEBHOOK_FLUSH_MS);
            if (typeof queue.timer.unref === 'function') queue.timer.unref();
        }
    } catch (err) {
        console.error('[sniperManager] webhook enqueue error:', err?.message || err);
    }
}

async function sendTestWebhook(accountIndex) {
    const accNum = normalizeAccNum(accountIndex);
    const cfg = getConfigStore(accNum).peek();
    const url = getEffectiveWebhookUrl(cfg);
    if (!url) {
        return {
            delivered: false,
            message: 'No valid Discord webhook is configured. Paste a webhook URL or enable the .env default.',
        };
    }
    const result = await postSniperWebhook(url, [{
        title: 'Sniper webhook test',
        description: 'This is a test message from the bunnyjellycat dashboard. Captured deletes, edits, and ghost pings will be delivered here.',
        color: 0x16a34a,
        footer: { text: `Account #${accNum}` },
        timestamp: new Date().toISOString(),
    }]);
    return {
        delivered: Boolean(result.delivered),
        message: result.delivered
            ? 'Test message delivered to the sniper webhook.'
            : `Webhook delivery failed (${result.error}).`,
    };
}

function handleRawMessageCreate(accountIndex, client, raw) {
    try {
        if (!raw || typeof raw !== 'object' || !raw.id || !raw.channel_id || !raw.author) return;
        const accNum = normalizeAccNum(accountIndex);
        const cfg = getConfigStore(accNum).peek();
        if (!cfg || !cfg.enabled) return;

        const channelId = String(raw.channel_id);
        let resolvedGuildId = raw.guild_id ? String(raw.guild_id) : null;
        if (!resolvedGuildId) {
            try {
                const cachedCh = client?.channels?.cache?.get(channelId);
                if (cachedCh?.guildId) resolvedGuildId = String(cachedCh.guildId);
            } catch { /* ignore lookup failure */ }
        }

        const isDm = !resolvedGuildId;
        if (!matchesScope(cfg, { isDm, guildId: resolvedGuildId, channelId })) return;

        if (cfg.ignoreBots && Boolean(raw.author.bot)) return;

        const selfId = client?.user?.id ? String(client.user.id) : null;
        if (cfg.ignoreSelf && selfId && String(raw.author.id) === selfId) return;

        const guildId = resolvedGuildId;

        const parsedCreated = raw.timestamp ? Date.parse(raw.timestamp) : NaN;
        const createdAtMs = Number.isFinite(parsedCreated) ? parsedCreated : Date.now();
        const messageId = String(raw.id);

        const cachedEntry = {
            messageId,
            channelId,
            guildId,
            isDm,
            authorId: raw.author.id ? String(raw.author.id) : '',
            author: buildAuthorName(raw.author),
            authorAvatar: buildAuthorAvatar(raw.author),
            content: typeof raw.content === 'string' ? raw.content : '',
            attachments: extractAttachments(raw.attachments),
            mentionsMe: detectMentionsMe(raw, selfId),
            createdAtMs,
            createdAt: new Date(createdAtMs).toISOString(),
        };

        setRingCacheEntry(getCache(accNum), messageId, cachedEntry);
    } catch (err) {
        console.error('[sniperManager] MESSAGE_CREATE error:', err?.message || err);
    }
}

function buildDeleteSnipeFromCache(accNum, client, cfg, messageId) {
    const cache = messageCaches.get(accNum);
    if (!cache) return null;
    const key = String(messageId);
    const cached = cache.get(key);
    if (!cached) return null;
    cache.delete(key);

    if (!matchesScope(cfg, cached)) return null;

    const ageMs = Date.now() - cached.createdAtMs;
    const isGhostPing = Boolean(
        cached.mentionsMe
        && cfg.trackGhostPings
        && ageMs >= 0
        && ageMs <= GHOST_PING_WINDOW_MS
    );

    if (isGhostPing) {
        return buildSnipeEntry(client, cached, 'ghost_ping');
    }
    if (cfg.trackDeletes) {
        return buildSnipeEntry(client, cached, 'delete');
    }
    return null;
}

function handleRawMessageDelete(accountIndex, client, raw) {
    try {
        if (!raw || typeof raw !== 'object' || !raw.id) return;
        const accNum = normalizeAccNum(accountIndex);
        const cfg = getConfigStore(accNum).peek();
        if (!cfg || !cfg.enabled) return;

        const entry = buildDeleteSnipeFromCache(accNum, client, cfg, raw.id);
        if (entry) {
            appendSnipeEntries(accNum, [entry]);
        }
    } catch (err) {
        console.error('[sniperManager] MESSAGE_DELETE error:', err?.message || err);
    }
}

function handleRawMessageDeleteBulk(accountIndex, client, raw) {
    try {
        if (!raw || typeof raw !== 'object' || !Array.isArray(raw.ids) || raw.ids.length === 0) return;
        const accNum = normalizeAccNum(accountIndex);
        const cfg = getConfigStore(accNum).peek();
        if (!cfg || !cfg.enabled) return;

        const entries = [];
        for (const id of raw.ids) {
            if (!id) continue;
            const entry = buildDeleteSnipeFromCache(accNum, client, cfg, id);
            if (entry) entries.push(entry);
        }
        if (entries.length > 0) {
            appendSnipeEntries(accNum, entries);
        }
    } catch (err) {
        console.error('[sniperManager] MESSAGE_DELETE_BULK error:', err?.message || err);
    }
}

function handleRawMessageUpdate(accountIndex, client, raw) {
    try {
        if (!raw || typeof raw !== 'object' || !raw.id) return;
        if (typeof raw.content !== 'string') return;
        const accNum = normalizeAccNum(accountIndex);
        const cfg = getConfigStore(accNum).peek();
        if (!cfg || !cfg.enabled || !cfg.trackEdits) return;

        const cache = messageCaches.get(accNum);
        if (!cache) return;
        const cached = cache.get(String(raw.id));
        if (!cached) return;
        if (!matchesScope(cfg, cached)) {
            cache.delete(String(raw.id));
            return;
        }

        if (raw.content === cached.content) return;

        const beforeContent = cached.content;
        const afterContent = raw.content;
        const attachments = Array.isArray(raw.attachments)
            ? extractAttachments(raw.attachments)
            : cached.attachments;

        cached.content = afterContent;
        cached.attachments = attachments;

        const entry = buildSnipeEntry(client, cached, 'edit', {
            content: afterContent,
            beforeContent,
            afterContent,
            attachments,
        });
        appendSnipeEntries(accNum, [entry]);
    } catch (err) {
        console.error('[sniperManager] MESSAGE_UPDATE error:', err?.message || err);
    }
}

function attachClient(client, index) {
    if (!client || client._bjcSniperAttached) return;
    if (!client.ws || typeof client.ws.on !== 'function') return;
    client._bjcSniperAttached = true;

    const accNum = normalizeAccNum(index);

    client.ws.on('MESSAGE_CREATE', (raw) => {
        handleRawMessageCreate(accNum, client, raw);
    });
    client.ws.on('MESSAGE_DELETE', (raw) => {
        handleRawMessageDelete(accNum, client, raw);
    });
    client.ws.on('MESSAGE_DELETE_BULK', (raw) => {
        handleRawMessageDeleteBulk(accNum, client, raw);
    });
    client.ws.on('MESSAGE_UPDATE', (raw) => {
        handleRawMessageUpdate(accNum, client, raw);
    });
}

module.exports = {
    getConfig,
    saveConfig,
    getLogs,
    clearLogs,
    getStats,
    getGuildList,
    sendTestWebhook,
    getPayload,
    clearCache,
    attachClient,
    handleRawMessageCreate,
    handleRawMessageDelete,
    handleRawMessageDeleteBulk,
    handleRawMessageUpdate,
    MAX_CACHE_ENTRIES,
};
