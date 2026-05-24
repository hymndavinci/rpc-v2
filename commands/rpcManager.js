const fs = require('fs');
const path = require('path');
const { RichPresence } = require('discord.js-selfbot-v13');
const statusManager = require('./statusManager');
const { atomicWriteJson } = require('../utils/atomicJson');

let workerClient = null;
try { workerClient = require('../utils/workerClient'); } catch (_) { workerClient = null; }

const lastPresenceFingerprints = new Map();
const lastRpcUpdateLogs = new Map();
let workerHealthCache = { at: 0, status: 'OFF', ms: 'N/A' };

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

const defaultData = {
    enabled: false,
    type: 'PLAYING',
    name: 'Hymn+',
    applicationId: '',
    details: '',
    state: '',
    largeImage: '',
    largeText: '',
    smallImage: '',
    smallText: '',
    button1Text: '',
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

function loadData(accountIndex) {
    const RPC_FILE = getRpcFile(accountIndex);
    if (!fs.existsSync(RPC_FILE)) return { ...defaultData };
    try {
        const loaded = JSON.parse(fs.readFileSync(RPC_FILE, 'utf8'));
        return { ...defaultData, ...loaded };
    } catch (e) { return { ...defaultData }; }
}

function saveData(data, accountIndex) {
    const RPC_FILE = getRpcFile(accountIndex);
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

    const startOffset = parseInt(data.startTimestamp);
    const endOffset = parseInt(data.endTimestamp);

    if (data.gameSpoofing) {
        const oldData = fs.existsSync(RPC_FILE) ? JSON.parse(fs.readFileSync(RPC_FILE, 'utf8')) : {};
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

    atomicWriteJson(RPC_FILE, data, 2);

    // Clear cache supaya image baru di-resolve ulang (per-account cache)
    clearImageCache(accountIndex);
}

function isExternalURL(url) {
    return url && (url.startsWith('http://') || url.startsWith('https://'));
}

// Cache hasil resolve external image per akun supaya nggak spam API tiap heartbeat
const imageCaches = new Map(); // key: accountIndex -> Map

function getImageCache(accountIndex) {
    const key = accountIndex || 1;
    if (!imageCaches.has(key)) imageCaches.set(key, new Map());
    return imageCaches.get(key);
}

// Clear cache kalau RPC data berubah (ganti image URL)
function clearImageCache(accountIndex) {
    const key = accountIndex || 1;
    if (imageCaches.has(key)) imageCaches.get(key).clear();
}

async function resolveImages(largeImage, smallImage, appId, client, accountIndex) {
    const result = { large: largeImage || null, small: smallImage || null };
    if (!appId || !client || !client.user) return result;

    const imageCache = getImageCache(accountIndex);
    const toResolve = [];
    const keys = [];

    if (largeImage && isExternalURL(largeImage)) {
        if (imageCache.has(largeImage)) {
            result.large = imageCache.get(largeImage);
        } else {
            toResolve.push(largeImage);
            keys.push('large');
        }
    }
    if (smallImage && isExternalURL(smallImage) && toResolve.length < 2) {
        if (imageCache.has(smallImage)) {
            result.small = imageCache.get(smallImage);
        } else {
            toResolve.push(smallImage);
            keys.push('small');
        }
    }

    if (toResolve.length === 0) return result;

    try {
        const assets = await RichPresence.getExternal(client, appId, ...toResolve);
        assets.forEach((asset, i) => {
            const resolved = `mp:${asset.external_asset_path}`;
            result[keys[i]] = resolved;
            imageCache.set(toResolve[i], resolved);
        });
        console.log(`[RPC] External image(s) resolved: ${toResolve.join(', ')}`);
    } catch (err) {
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

    if (!workerClient || !workerClient.isConfigured || !workerClient.isConfigured()) {
        workerHealthCache = { at: now, status: 'OFF', ms: 'N/A' };
        return workerHealthCache;
    }

    const started = Date.now();
    try {
        const health = await Promise.race([
            workerClient.getHealth(),
            new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), 4_000))
        ]);
        const ms = Date.now() - started;
        const online = health && health.success !== false;
        workerHealthCache = { at: now, status: online ? 'ON' : 'OFF', ms: `${ms}ms` };
    } catch (_) {
        workerHealthCache = { at: now, status: 'OFF', ms: 'N/A' };
    }
    return workerHealthCache;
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
        accounts: String(process.env.TOKENS ? process.env.TOKENS.split(',').filter(Boolean).length : ''),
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
            const renderedName = renderTemplate(data.name || 'Hymn+', ctx, 128);
            const renderedDetails = renderTemplate(data.details || '', ctx, 128);
            const renderedState = renderTemplate(data.state || '', ctx, 128);
            const renderedLargeText = renderTemplate(data.largeText || '', ctx, 128);
            const renderedSmallText = renderTemplate(data.smallText || '', ctx, 128);
            const renderedButton1Text = renderTemplate(data.button1Text || '', ctx, 32);
            const renderedButton2Text = renderTemplate(data.button2Text || '', ctx, 32);

            const rpcActivity = {
                type: data.type.toUpperCase(),
                application_id: appId,
                name: renderedName || 'Hymn+',
                details: renderedDetails || undefined,
                state: renderedState || undefined,
                assets: {},
                buttons: [],
                metadata: { button_urls: [] }
            };

            if (data.type.toUpperCase() === 'STREAMING') {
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
                delete rpcActivity.details;
                delete rpcActivity.state;
                rpcActivity.assets = {};
                delete rpcActivity.buttons;
                delete rpcActivity.metadata;

                rpcActivity.type = 'PLAYING';
                rpcActivity.timestamps = { start: data.epochGameTimestamp || Date.now() };

                if (data.selectedGame === 'minecraft') {
                    rpcActivity.application_id = '1402418491272986635';
                    rpcActivity.name = 'Minecraft';
                    rpcActivity.assets.large_image = 'https://cdn.discordapp.com/app-icons/1402418491272986635/166fbad351ecdd02d11a3b464748f66b.png?size=240&keep_aspect_ratio=false';
                } else if (data.selectedGame === 'genshin') {
                    rpcActivity.application_id = '762434991303950386';
                    rpcActivity.name = 'Genshin Impact';
                    rpcActivity.assets.large_image = 'https://cdn.discordapp.com/app-icons/762434991303950386/eb0e25b739e4fa38c1671a3d1edcd1e0.png?size=240&keep_aspect_ratio=false';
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

            // Buttons
            const isValidUrl = (url) => url && (url.startsWith('http://') || url.startsWith('https://'));
            if (renderedButton1Text && isValidUrl(data.button1Url)) {
                rpcActivity.buttons.push(renderedButton1Text);
                rpcActivity.metadata.button_urls.push(data.button1Url);
            }
            if (renderedButton2Text && isValidUrl(data.button2Url)) {
                rpcActivity.buttons.push(renderedButton2Text);
                rpcActivity.metadata.button_urls.push(data.button2Url);
            }
            if (rpcActivity.buttons && rpcActivity.buttons.length === 0) {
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
    loadData,
    saveData,
    setPresence,
    renderTemplate,
    buildTemplateContext,
    initialize: async (client, accountIndex) => {
        const data = loadData(accountIndex);
        await setPresence(client, data, accountIndex);
    }
};