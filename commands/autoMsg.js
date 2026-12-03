const fs = require('fs');
const path = require('path');
const { getStore } = require('../utils/jsonStore');

const DATA_DIR = path.join(__dirname, '../data');
const LEGACY_CONFIG_PATH = path.join(DATA_DIR, 'auto_msg.json');

// Store active intervals: Map<clientId:channelId, IntervalID>
let activeTimers = new Map();

// Helper to calculate milliseconds
function getMilliseconds(val, unit) {
    val = parseInt(val);
    if (isNaN(val)) return null;
    // Node setTimeout clamp ke 2^31-1 ms (~24.8 hari) — di atas itu interval
    // besar melenceng jadi ~1 ms (spam pesan). Cap eksplisit.
    const MAX_MS = 2147483647;
    switch (unit) {
        case 'second': return Math.min(val * 1000, MAX_MS);
        case 'minute': return Math.min(val * 60 * 1000, MAX_MS);
        case 'hour': return Math.min(val * 60 * 60 * 1000, MAX_MS);
        case 'day': return Math.min(val * 24 * 60 * 60 * 1000, MAX_MS);
        default: return null;
    }
}

function normalizeAccountIndex(accountIndex) {
    const parsed = Number.parseInt(accountIndex, 10);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

// Auto Msg PER-AKUN: tiap akun punya data/auto_msg_<n>.json (pola status_N/rpc_N).
// Timer dijalankan per-client, jadi list global bikin pesan terkirim oleh SEMUA
// akun sekaligus. Legacy data/auto_msg.json hanya jadi seed akun 1 (main)
// sampai akun tersebut menyimpan file per-akunnya sendiri.
function getConfigPath(accountIndex) {
    const normalized = normalizeAccountIndex(accountIndex);
    if (!normalized) return LEGACY_CONFIG_PATH;
    return path.join(DATA_DIR, `auto_msg_${normalized}.json`);
}

function readListFile(configPath) {
    if (!fs.existsSync(configPath)) return null;
    try {
        const data = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        return Array.isArray(data) ? data : [];
    } catch (e) {
        return [];
    }
}

// Cache in-memory + debounce flush via jsonStore (#21), satu store per file
// akun (registry getStore berbagi cache untuk path yang sama).
function getListStore(accountIndex) {
    return getStore(getConfigPath(accountIndex), { defaultValue: () => [], indent: 4 });
}

function loadData(accountIndex) {
    const configPath = getConfigPath(accountIndex);
    // File per-akun ada (termasuk yang korup → []): pakai store, jangan seed.
    // hasFile() — bukan fs.existsSync — supaya loadData() sesaat setelah
    // saveData() (flush debounce belum menulis) tetap membaca cache store.
    if (getListStore(accountIndex).hasFile()) return getListStore(accountIndex).get();

    // Seed legacy: hanya untuk akun 1 supaya job lama tidak jalan di semua akun.
    const normalized = normalizeAccountIndex(accountIndex);
    if (configPath !== LEGACY_CONFIG_PATH && normalized === 1) {
        const legacy = readListFile(LEGACY_CONFIG_PATH);
        if (legacy !== null) return legacy;
    }

    return [];
}

function saveData(data, accountIndex) {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    getListStore(accountIndex).set(data);
}

async function initialize(client, accountIndex) {
    console.log("[Auto Msg] Initializing...");
    if (client._autoMsgInitialized) return;
    client._autoMsgInitialized = true;

    const idx = normalizeAccountIndex(accountIndex) ||
        normalizeAccountIndex(client.accountIndex ?? client._accountIndex);
    const saved = loadData(idx);

    let count = 0;
    for (const item of saved) {
        try {
            await startTimer(client, item.channelId, item.message, item.interval, item.unit);
            count++;
        } catch (e) {
            console.error(`[Auto Msg] Failed to restore for channel ${item.channelId}:`, e.message);
        }
    }
    console.log(`[Auto Msg] Restored ${count} timers.`);
}

async function startTimer(client, channelId, messageContent, intervalVal, unit) {
    // Clear existing timer for this channel/user/client if any
    stopTimer(channelId, client.user?.id);

    const ms = getMilliseconds(intervalVal, unit);
    if (!ms || ms < 1000) throw new Error("Invalid interval (Min 1 second)");

    let target;
    let targetType = 'channel';

    // Try Channel First
    let channel = null;
    try {
        channel = await client.channels.fetch(channelId).catch(() => null);
    } catch (e) { }

    if (channel) {
        const isTextChannel = typeof channel.isText === 'function'
            ? channel.isText()
            : typeof channel.send === 'function';
        if (!isTextChannel) {
            throw new Error("Target channel is not a text channel");
        }
        if (channel.guild) {
            if (!channel.permissionsFor(client.user)?.has('SEND_MESSAGES')) {
                throw new Error("Missing SEND_MESSAGES permission in Channel");
            }
        }
        target = channel;
    }

    // Try User Second (if not channel)
    if (!target) {
        try {
            const user = await client.users.fetch(channelId).catch(() => null);
            if (user) {
                target = user; // Users have .send() method too
                targetType = 'user';
            }
        } catch (e) { }
    }

    if (!target) throw new Error("ID not found (Must be a valid Channel ID or User ID)");

    // Interval Function
    const timer = setInterval(async () => {
        try {
            await target.send(messageContent);
        } catch (e) {
            console.error(`[Auto Msg] Failed to send to ${targetType} ${channelId}:`, e.message);
        }
    }, ms);
    if (typeof timer.unref === 'function') timer.unref();

    activeTimers.set(`${client.user?.id || 'unknown'}:${channelId}`, timer);
    return true;
}

function stopTimer(channelId, clientId = null) {
    if (clientId) {
        const key = `${clientId}:${channelId}`;
        if (activeTimers.has(key)) {
            clearInterval(activeTimers.get(key));
            activeTimers.delete(key);
        }
        return;
    }

    for (const [key, timer] of activeTimers) {
        if (key.endsWith(`:${channelId}`)) {
            clearInterval(timer);
            activeTimers.delete(key);
        }
    }
}

// API Methods
function addAutoMsg(channelId, message, interval, unit, accountIndex) {
    const list = loadData(accountIndex);
    // Check duplication? Allow update.
    const index = list.findIndex(x => x.channelId === channelId);

    if (index >= 0) {
        list[index] = { channelId, message, interval, unit };
    } else {
        list.push({ channelId, message, interval, unit });
    }

    saveData(list, accountIndex);
}

function removeAutoMsg(channelId, accountIndex, clientId = null) {
    const list = loadData(accountIndex);
    const newList = list.filter(x => x.channelId !== channelId);
    saveData(newList, accountIndex);
    // Hanya matikan timer milik client ini kalau clientId diketahui,
    // supaya job channel yang sama milik akun lain tidak ikut mati.
    stopTimer(channelId, clientId);
}

function getList(accountIndex) {
    return loadData(accountIndex);
}

function stopAll() {
    for (const timer of activeTimers.values()) {
        clearInterval(timer);
    }
    activeTimers.clear();
}

module.exports = { initialize, startTimer, stopTimer, stopAll, close: stopAll, addAutoMsg, removeAutoMsg, getList };
