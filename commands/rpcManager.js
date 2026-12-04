const fs = require('fs');
const path = require('path');
const { RichPresence } = require('discord.js-selfbot-v13');
const statusManager = require('./statusManager');
const { getStore } = require('../utils/jsonStore');

let workerClient = null;
try { workerClient = require('../utils/workerClient'); } catch (_) { workerClient = null; }

const lastPresenceFingerprints = new Map();
const lastRpcUpdateLogs = new Map();
let workerHealthCache = { at: 0, status: 'OFF', ms: 'N/A' };
let workerHealthInFlight = null;

function envBool(name, fallback = false) {
    const raw = process.env[name];
    if (raw === undefined || raw === null || raw === '') return fallback;
    return ['1', 'true', 'yes', 'on'].includes(String(raw).trim().toLowerCase());
}

function envInt(name, fallback, min = 0) {
    const n = Number.parseInt(process.env[name], 10);
    if (!Number.isFinite(n)) return fallback;
    return Math.max(min, n);
}

function getRpcLogMode() {
    const mode = String(process.env.RPC_LOG_MODE || 'compact').trim().toLowerCase();
    if (['silent', 'compact', 'verbose'].includes(mode)) return mode;
    if (envBool('RPC_VERBOSE_LOGS', false)) return 'verbose';
    if (envBool('RPC_SILENT_LOGS', false)) return 'silent';
    return 'compact';
}

function shouldLogRpcUpdate(accountIndex) {
    const mode = getRpcLogMode();
    if (mode === 'silent') return false;
    if (mode === 'verbose') return true;

    const now = Date.now();
    const key = String(accountIndex || 1);
    const interval = envInt('RPC_LOG_INTERVAL_MS', 60 * 60 * 1000, 30 * 1000);
    const last = lastRpcUpdateLogs.get(key) || 0;

    if (now - last < interval) return false;
    lastRpcUpdateLogs.set(key, now);
    return true;
}

const DATA_DIR = path.join(__dirname, '..', 'data');

function getRpcFile(accountIndex) {
    return path.join(DATA_DIR, `rpc_${accountIndex || 1}.json`);
}

const PRESETS_FILE = path.join(DATA_DIR, 'rpc_presets.json');

// Cache in-memory + debounce flush via jsonStore (#21). Preset dibaca di
// tiap heartbeat game-spoofing (setPresence), jadi cache menghilangkan
// baca+parse disk tiap 30 dtk.
const presetsStore = getStore(PRESETS_FILE, {
    defaultValue: () => ({}),
    indent: 2,
    onError: (e) => console.error('[RPC] Failed to load presets:', e.message),
});

function loadPresets() {
    return presetsStore.get();
}

function savePresets(presets) {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    presetsStore.set(presets);
}

function addPreset(key, preset) {
    const presets = loadPresets();
    presets[key] = {
        name: preset.name || key,
        applicationId: preset.applicationId || '',
        image: preset.image || ''
    };
    savePresets(presets);
    return presets[key];
}

function deletePreset(key) {
    const presets = loadPresets();
    if (presets[key]) {
        delete presets[key];
        savePresets(presets);
        return true;
    }
    return false;
}

const defaultData = {
    enabled: false,
    type: 'PLAYING',
    name: 'bunnyjellycat',
    applicationId: '',
    details: '',
    state: '',
    largeImage: '',
    largeText: '',
    smallImage: '',
    smallText: '',
    button1Text: '',
    button1Url: '',
    button2Text: '',
    button2Url: '',
    enableProgressBar: false,
    startTimestamp: 0,
    endTimestamp: 0,
    spoofEnabled: false,
    spoofType: 'none',
    gameSpoofing: false,
    selectedGame: 'none'
};

// Cache in-memory + debounce flush via jsonStore (#21), satu store per file
// akun. Ini menutup race heartbeat RPC (baca tiap 30 dtk) vs POST /api/rpc
// (tulis): keduanya kini lewat cache + antrean tulis yang sama dalam proses.
function getRpcStore(accountIndex) {
    return getStore(getRpcFile(accountIndex), {
        defaultValue: () => ({ ...defaultData }),
        indent: 2,
        normalize: (data) => ({ ...defaultData, ...(data || {}) }),
    });
}

function loadData(accountIndex) {
    return getRpcStore(accountIndex).get();
}

function saveData(data, accountIndex) {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

    const startOffset = parseInt(data.startTimestamp);
    const endOffset = parseInt(data.endTimestamp);

    if (data.gameSpoofing) {
        const oldData = loadData(accountIndex);
        if (!oldData.gameSpoofing || oldData.selectedGame !== data.selectedGame || !oldData.epochGameTimestamp) {
            data.epochGameTimestamp = Date.now();
        } else {
            data.epochGameTimestamp = oldData.epochGameTimestamp;
        }
    }

    if (data.enableProgressBar && !isNaN(endOffset) && endOffset > 0) {
        const realStart = Date.now() - (isNaN(startOffset) ? 0 : startOffset);
        data.epochTimestamp = realStart;
        data.epochEndTimestamp = realStart + endOffset;
    } else {
        delete data.epochEndTimestamp;
        if (!isNaN(startOffset) && startOffset > 0) {
            data.epochTimestamp = Date.now() - startOffset;
        } else {
            delete data.epochTimestamp;
        }
    }

    getRpcStore(accountIndex).set(data);

    // Clear cache supaya image baru di-resolve ulang (per-account cache)
    clearImageCache(accountIndex);
}

function isExternalURL(url) {
    return url && (url.startsWith('http://') || url.startsWith('https://'));
}

// Cache hasil resolve external image per akun supaya nggak spam API tiap heartbeat.
// Negative cache (5 menit) mencegah URL gambar yang gagal di-resolve terus-menerus
// memicu request gagal ke Discord di tiap tick heartbeat.
const IMAGE_NEGATIVE_CACHE_TTL_MS = 5 * 60 * 1000;
const imageCaches = new Map(); // key: accountIndex -> Map<url, resolvedPath>
const imageFailureCaches = new Map(); // key: accountIndex -> Map<url, failedAtMs>

function getImageCache(accountIndex) {
    const key = accountIndex || 1;
    if (!imageCaches.has(key)) imageCaches.set(key, new Map());
    return imageCaches.get(key);
}

function getImageFailureCache(accountIndex) {
    const key = accountIndex || 1;
    if (!imageFailureCaches.has(key)) imageFailureCaches.set(key, new Map());
    return imageFailureCaches.get(key);
}

function isNegativelyCached(failureCache, url, now = Date.now()) {
    if (!failureCache.has(url)) return false;
    const failedAt = failureCache.get(url);
    if (now - failedAt < IMAGE_NEGATIVE_CACHE_TTL_MS) return true;
    failureCache.delete(url);
    return false;
}

// Clear cache kalau RPC data berubah (ganti image URL)
function clearImageCache(accountIndex) {
    const key = accountIndex || 1;
    if (imageCaches.has(key)) imageCaches.get(key).clear();
    if (imageFailureCaches.has(key)) imageFailureCaches.get(key).clear();
}

async function resolveImages(largeImage, smallImage, appId, client, accountIndex) {
    const result = { large: largeImage || null, small: smallImage || null };
    if (!appId || !client || !client.user) return result;

    const imageCache = getImageCache(accountIndex);
    const failureCache = getImageFailureCache(accountIndex);
    const now = Date.now();
    const toResolve = [];
    const keys = [];

    if (largeImage && isExternalURL(largeImage)) {
        if (imageCache.has(largeImage)) {
            result.large = imageCache.get(largeImage);
        } else if (isNegativelyCached(failureCache, largeImage, now)) {
            result.large = null;
        } else {
            toResolve.push(largeImage);
            keys.push('large');
        }
    }
    if (smallImage && isExternalURL(smallImage) && toResolve.length < 2) {
        if (imageCache.has(smallImage)) {
            result.small = imageCache.get(smallImage);
        } else if (isNegativelyCached(failureCache, smallImage, now)) {
            result.small = null;
        } else {
            toResolve.push(smallImage);
            keys.push('small');
        }
    }

    if (toResolve.length === 0) return result;

    try {
        const assets = await RichPresence.getExternal(client, appId, ...toResolve);
        const resolvedList = Array.isArray(assets) ? assets : [];
        const resolvedUrls = [];
        const failedAt = Date.now();
        toResolve.forEach((url, i) => {
            const asset = resolvedList[i];
            if (asset && asset.external_asset_path) {
                const resolved = `mp:${asset.external_asset_path}`;
                result[keys[i]] = resolved;
                imageCache.set(url, resolved);
                failureCache.delete(url);
                resolvedUrls.push(url);
            } else {
                result[keys[i]] = null;
                failureCache.set(url, failedAt);
            }
        });
        if (resolvedUrls.length > 0) {
            console.log(`[RPC] External image(s) resolved: ${resolvedUrls.join(', ')}`);
        }
    } catch (err) {
        const failedAt = Date.now();
        toResolve.forEach((url, i) => {
            result[keys[i]] = null;
            failureCache.set(url, failedAt);
        });
        console.error('[RPC] Failed to resolve external images:', err.message);
    }

    return result;
}


function formatUptime(ms) {
    const totalSec = Math.max(0, Math.floor(Number(ms || 0) / 1000));
    const d = Math.floor(totalSec / 86400);
    const h = Math.floor((totalSec % 86400) / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    if (d > 0) return `${d}d ${h}h ${m}m`;
    if (h > 0) return `${h}h ${m}m`;
    return `${m}m`;
}

function safeText(value, maxLen = 128) {
    return String(value ?? '').replace(/\s+/g, ' ').trim().slice(0, maxLen);
}

async function getWorkerContext() {
    const now = Date.now();
    if (now - workerHealthCache.at < 25_000) return workerHealthCache;
    if (workerHealthInFlight) return workerHealthInFlight;

    if (!workerClient || !workerClient.isConfigured || !workerClient.isConfigured()) {
        workerHealthCache = { at: now, status: 'OFF', ms: 'N/A' };
        return workerHealthCache;
    }

    workerHealthInFlight = (async () => {
        const started = Date.now();
        let timer = null;
        try {
            const health = await Promise.race([
                workerClient.getHealth(),
                new Promise((_, reject) => {
                    timer = setTimeout(() => reject(new Error('timeout')), 4_000);
                    if (typeof timer.unref === 'function') timer.unref();
                })
            ]);
            const ms = Date.now() - started;
            const online = health && health.success !== false;
            workerHealthCache = { at: Date.now(), status: online ? 'ON' : 'OFF', ms: `${ms}ms` };
        } catch {
            workerHealthCache = { at: Date.now(), status: 'OFF', ms: 'N/A' };
        } finally {
            if (timer) clearTimeout(timer);
            workerHealthInFlight = null;
        }
        return workerHealthCache;
    })();

    return workerHealthInFlight;
}

function countConfiguredAccounts() {
    const numbered = Object.keys(process.env)
        .filter((k) => /^TOKEN_\d+$/.test(k) && String(process.env[k] || '').trim());
    if (numbered.length > 0) return numbered.length;
    if (process.env.TOKENS) {
        const list = process.env.TOKENS.split(',').map((s) => s.trim()).filter(Boolean);
        if (list.length > 0) return list.length;
    }
    if (String(process.env.TOKEN || '').trim()) return 1;
    return 0;
}

async function buildTemplateContext(client, accountIndex) {
    const now = new Date();
    const pingNum = Math.max(0, Math.round(client?.ws?.ping || 0));
    const worker = await getWorkerContext();
    const guilds = client?.guilds?.cache?.size || 0;
    const mem = process.memoryUsage();
    const memMb = Math.round((mem.heapUsed || 0) / 1024 / 1024);
    const rssMb = Math.round((mem.rss || 0) / 1024 / 1024);
    let users = 0;
    try {
        users = client.guilds.cache.reduce((sum, guild) => sum + (guild.memberCount || 0), 0);
    } catch (_) {
        users = 0;
    }

    const wibTime = now.toLocaleTimeString('id-ID', {
        timeZone: 'Asia/Jakarta',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false
    });
    const wibFull = now.toLocaleTimeString('id-ID', {
        timeZone: 'Asia/Jakarta',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hour12: false
    });
    const wibDate = now.toLocaleDateString('id-ID', {
        timeZone: 'Asia/Jakarta',
        day: '2-digit',
        month: 'short',
        year: 'numeric'
    });
    const day = now.toLocaleDateString('id-ID', {
        timeZone: 'Asia/Jakarta',
        weekday: 'long'
    });
    const shortDate = now.toLocaleDateString('id-ID', {
        timeZone: 'Asia/Jakarta',
        day: '2-digit',
        month: '2-digit'
    });
    const isoDate = now.toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });

    return {
        ping: String(pingNum),
        latency: `${pingNum}ms`,
        uptime: formatUptime(client?.uptime || process.uptime() * 1000),
        process_uptime: formatUptime(process.uptime() * 1000),
        time: now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', hour12: false }),
        seconds: now.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false }),
        date: now.toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' }),
        wib: wibTime,
        wib_full: wibFull,
        wib_date: wibDate,
        day,
        short_date: shortDate,
        iso_date: isoDate,
        memory: `${memMb}MB`,
        ram: `${memMb}MB`,
        rss: `${rssMb}MB`,
        platform: process.platform,
        node: process.version,
        pid: String(process.pid),
        worker_status: worker.status,
        worker_ms: worker.ms,
        accounts: String(countConfiguredAccounts()),
        guilds: String(guilds),
        users: String(users),
        index: String(accountIndex || 1),
        account: String(accountIndex || 1),
        username: client?.user?.username || '',
        tag: client?.user?.tag || client?.user?.username || ''
    };
}

function renderTemplate(input, ctx, maxLen = 128) {
    const raw = String(input || '');
    if (!raw) return '';
    return safeText(raw.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, key) => {
        return Object.prototype.hasOwnProperty.call(ctx, key) ? ctx[key] : match;
    }), maxLen);
}

function makePresenceFingerprint(payload) {
    try { return JSON.stringify(payload); } catch (_) { return String(Date.now()); }
}

async function setPresence(client, data, accountIndex) {
    if (!client.user) return;

    try {
        const activities = [];

        if (data.enabled) {
            const appId = data.applicationId || client.user.id;
            const ctx = await buildTemplateContext(client, accountIndex);
            const renderedName = renderTemplate(data.name || 'bunnyjellycat', ctx, 128);
            const renderedDetails = renderTemplate(data.details || '', ctx, 128);
            const renderedState = renderTemplate(data.state || '', ctx, 128);
            const renderedLargeText = renderTemplate(data.largeText || '', ctx, 128);
            const renderedSmallText = renderTemplate(data.smallText || '', ctx, 128);
            const renderedButton1Text = renderTemplate(data.button1Text || '', ctx, 32);
            const renderedButton2Text = renderTemplate(data.button2Text || '', ctx, 32);

            const activityType = String(data.type || 'PLAYING').toUpperCase();
            const rpcActivity = {
                type: activityType,
                application_id: appId,
                name: renderedName || 'bunnyjellycat',
                details: renderedDetails || undefined,
                state: renderedState || undefined,
                assets: {},
                buttons: [],
                metadata: { button_urls: [] }
            };

            if (activityType === 'STREAMING') {
                rpcActivity.url = 'https://twitch.tv/discord';
            }

            // Timestamps
            if (data.enableProgressBar && data.epochEndTimestamp > 0) {
                rpcActivity.timestamps = {
                    start: data.epochTimestamp || Date.now(),
                    end: data.epochEndTimestamp
                };
            } else if (data.epochTimestamp && data.epochTimestamp > 0) {
                rpcActivity.timestamps = { start: data.epochTimestamp };
            } else if (data.startTimestamp > 0) {
                rpcActivity.timestamps = { start: Date.now() - parseInt(data.startTimestamp) };
            }

            // --- SPOOFING LOGIC ---
            if (data.gameSpoofing) {
                // Keep the same raw-activity flow used by the working base games.
                // Do NOT replace the activity with a RichPresence instance.
                delete rpcActivity.details;
                delete rpcActivity.state;
                rpcActivity.assets = {};
                rpcActivity.buttons = [];
                rpcActivity.metadata = { button_urls: [] };

                rpcActivity.type = 'PLAYING';
                rpcActivity.timestamps = { start: data.epochGameTimestamp || Date.now() };

                const gamePresets = loadPresets();
                const game = gamePresets[data.selectedGame];
                if (game) {
                    rpcActivity.application_id = game.applicationId;
                    rpcActivity.name = game.name;

                    if (game.image) {
                        rpcActivity.assets.large_image = game.image;
                    }
                }

            } else if (data.spoofEnabled) {
                if (data.spoofType === 'crunchyroll') {
                    rpcActivity.application_id = '981509069309354054';
                } else if (data.spoofType === 'playstation') {
                    rpcActivity.application_id = '1008890872156405890';
                    rpcActivity.platform = 'ps5';
                }

                // Resolve images with (possibly spoofed) appId
                const spoofAppId = rpcActivity.application_id;
                const images = await resolveImages(data.largeImage, data.smallImage, spoofAppId, client, accountIndex);
                if (images.large) {
                    rpcActivity.assets.large_image = images.large;
                    if (renderedLargeText) rpcActivity.assets.large_text = renderedLargeText;
                }
                if (images.small) {
                    rpcActivity.assets.small_image = images.small;
                    if (renderedSmallText) rpcActivity.assets.small_text = renderedSmallText;
                }

            } else {
                // Normal mode — resolve external images
                const images = await resolveImages(data.largeImage, data.smallImage, appId, client, accountIndex);
                if (images.large) {
                    rpcActivity.assets.large_image = images.large;
                    if (renderedLargeText) rpcActivity.assets.large_text = renderedLargeText;
                }
                if (images.small) {
                    rpcActivity.assets.small_image = images.small;
                    if (renderedSmallText) rpcActivity.assets.small_text = renderedSmallText;
                }
            }

            if (Object.keys(rpcActivity.assets).length === 0) delete rpcActivity.assets;

            // Buttons -- normalize the containers before using push().
            // Some activity variants (including game spoofing) intentionally omit
            // button metadata, so never assume these arrays already exist.
            const isValidUrl = (url) => url && (url.startsWith('http://') || url.startsWith('https://'));
            const hasButton1 = !data.gameSpoofing && renderedButton1Text && isValidUrl(data.button1Url);
            const hasButton2 = !data.gameSpoofing && renderedButton2Text && isValidUrl(data.button2Url);
            if (!data.gameSpoofing && (hasButton1 || hasButton2)) {
                if (!Array.isArray(rpcActivity.buttons)) rpcActivity.buttons = [];
                if (!rpcActivity.metadata || typeof rpcActivity.metadata !== 'object') rpcActivity.metadata = {};
                if (!Array.isArray(rpcActivity.metadata.button_urls)) rpcActivity.metadata.button_urls = [];

                if (hasButton1) {
                    rpcActivity.buttons.push(renderedButton1Text);
                    rpcActivity.metadata.button_urls.push(data.button1Url);
                }
                if (hasButton2) {
                    rpcActivity.buttons.push(renderedButton2Text);
                    rpcActivity.metadata.button_urls.push(data.button2Url);
                }
            } else {
                // No valid buttons: keep the activity clean and avoid sending
                // empty/undefined button metadata.
                delete rpcActivity.buttons;
                delete rpcActivity.metadata;
            }

            activities.push(rpcActivity);
        }

        // Custom Status Activity
        const statusData = statusManager.loadData(accountIndex);
        const statusActivity = statusManager.getStatusActivity(statusData);
        if (statusActivity) {
            activities.push(statusActivity);
        }

        const presencePayload = {
            status: statusData.status || 'online',
            afk: false,
            activities: activities
        };

        const fpKey = `${client.user.id}:${accountIndex || 1}`;
        const fp = makePresenceFingerprint(presencePayload);
        if (lastPresenceFingerprints.get(fpKey) === fp) return;

        // Set Presence
        await client.user.setPresence(presencePayload);
        lastPresenceFingerprints.set(fpKey, fp);
        if (data.enabled && shouldLogRpcUpdate(accountIndex)) {
            const activity = presencePayload.activities[0] || {};
            console.log(`[RPC] Updated akun ${accountIndex || 1}: ${activity.details || activity.name || 'activity'} | ${activity.state || '-'}`);
        }

    } catch (e) {
        console.error("[RPC] Error setting presence:", e);
    }
}

module.exports = {
    defaultData,
    IMAGE_NEGATIVE_CACHE_TTL_MS,
    loadData,
    saveData,
    setPresence,
    resolveImages,
    clearImageCache,
    getWorkerContext,
    renderTemplate,
    buildTemplateContext,
    loadPresets,
    addPreset,
    deletePreset,
    initialize: async (client, accountIndex) => {
        if (client && typeof client.on === 'function') {
            if (client._rpcShardResetHandler) {
                client.off('shardResume', client._rpcShardResetHandler);
                client.off('shardReady', client._rpcShardResetHandler);
            }
            client._rpcShardResetHandler = () => {
                const fpKey = `${client.user?.id}:${accountIndex || 1}`;
                lastPresenceFingerprints.delete(fpKey);
                Promise.resolve()
                    .then(() => setPresence(client, loadData(accountIndex), accountIndex))
                    .catch(() => {});
            };
            client.on('shardResume', client._rpcShardResetHandler);
            client.on('shardReady', client._rpcShardResetHandler);
        }
        const data = loadData(accountIndex);
        await setPresence(client, data, accountIndex);
    }
};