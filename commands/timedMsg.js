const fs = require('fs');
const path = require('path');
const cron = require('node-cron');
const { getStore } = require('../utils/jsonStore');

const DATA_DIR = path.join(__dirname, '../data');
const LEGACY_CONFIG_PATH = path.join(DATA_DIR, 'timed_msg.json');

let activeJobs = new Map();

function normalizeAccountIndex(accountIndex) {
    const parsed = Number.parseInt(accountIndex, 10);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

// Timed Msg PER-AKUN: tiap akun punya data/timed_msg_<n>.json (pola status_N/rpc_N).
// Job dijalankan per-client, jadi list global bikin pesan terkirim oleh SEMUA
// akun sekaligus. Legacy data/timed_msg.json hanya jadi seed akun 1 (main)
// sampai akun tersebut menyimpan file per-akunnya sendiri.
function getConfigPath(accountIndex) {
    const normalized = normalizeAccountIndex(accountIndex);
    if (!normalized) return LEGACY_CONFIG_PATH;
    return path.join(DATA_DIR, `timed_msg_${normalized}.json`);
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

async function executeMessage(client, item) {
    const jobId = item.id;
    const idx = normalizeAccountIndex(client?.accountIndex ?? client?._accountIndex);
    try {
        console.log(`[Timed Msg] Executing ${jobId} for ${item.channelId}...`);

        let target;
        try {
            const channel = await client.channels.fetch(item.channelId).catch(() => null);
            if (channel && channel.isText()) target = channel;
            else {
                const user = await client.users.fetch(item.channelId).catch(() => null);
                if (user) target = user;
            }
        } catch (e) { }

        if (target) {
            await target.send(item.message);
            console.log(`[Timed Msg] SUCCESS: Sent to ${item.channelId}`);
        } else {
            console.warn(`[Timed Msg] FAILED: Target ${item.channelId} not found.`);
        }
    } catch (e) {
        console.error(`[Timed Msg] Error executing ${jobId}:`, e.message);
    } finally {
        removeTimedMsg(jobId, idx);
    }
}

async function initialize(client) {
    console.log("[Timed Msg] Initializing...");
    if (client._timedMsgInitialized) return;
    client._timedMsgInitialized = true;

    const idx = normalizeAccountIndex(client.accountIndex ?? client._accountIndex);
    const saved = loadData(idx);
    const now = Date.now();
    let count = 0;


    for (const item of saved) {
        const targetTime = new Date(item.timestamp).getTime();

        if (targetTime <= now) {
            console.log(`[Timed Msg] Found missed message ${item.id}. Sending immediately...`);
            executeMessage(client, item).catch(err => {
                console.error(`[Timed Msg] Missed message ${item.id} error:`, err.message);
                removeTimedMsg(item.id, idx);
            });
        } else {

            scheduleMessage(client, item);
            count++;
        }
    }

    console.log(`[Timed Msg] Scheduled ${count} future messages.`);
}

function scheduleMessage(client, item) {
    const jobId = item.id;
    if (activeJobs.has(jobId)) {
        activeJobs.get(jobId).stop();
        activeJobs.delete(jobId);
    }

    const date = new Date(item.timestamp);
    if (Number.isNaN(date.getTime())) return;

    const targetYear = date.getFullYear();
    const seconds = date.getSeconds();
    const minutes = date.getMinutes();
    const hours = date.getHours();
    const day = date.getDate();
    const month = date.getMonth() + 1;
    const cronPattern = `${seconds} ${minutes} ${hours} ${day} ${month} *`;

    try {
        const task = cron.schedule(cronPattern, () => {
            if (new Date().getFullYear() !== targetYear) return;
            executeMessage(client, item);
        });
        activeJobs.set(jobId, task);
    } catch (e) {
        console.error(`[Timed Msg] Failed to schedule ${jobId}:`, e.message);
    }
}

function addTimedMsg(client, channelId, message, timestamp, timezone, accountIndex) {
    // Index eksplisit dari route (cookie) lebih diutamakan agar add/remove
    // selalu menyentuh file akun yang sama — mencegah job orphan di file legacy.
    const idx = normalizeAccountIndex(
        accountIndex ?? client?.accountIndex ?? client?._accountIndex
    );
    const list = loadData(idx);
    const id = Date.now().toString(36) + Math.random().toString(36).substr(2);

    const newItem = {
        id,
        channelId,
        message,
        timestamp, // ISO string
        timezone
    };

    list.push(newItem);
    saveData(list, idx);

    // Schedule
    scheduleMessage(client, newItem);
    return newItem;
}

function removeTimedMsg(id, accountIndex) {
    const idx = normalizeAccountIndex(accountIndex);

    if (idx) {
        const list = loadData(idx);
        const newList = list.filter(x => x.id !== id);
        if (newList.length !== list.length) saveData(newList, idx);
    } else {
        // Index tidak diketahui: cari & hapus dari semua file per-akun + legacy.
        let candidates = [];
        try {
            candidates = fs.readdirSync(DATA_DIR)
                .filter(name => /^timed_msg(_\d+)?\.json$/.test(name))
                .map(name => path.join(DATA_DIR, name));
        } catch (_) { }

        for (const filePath of candidates) {
            // Lewat store (bukan tulis disk langsung) agar cache tetap koheren.
            const fileStore = getStore(filePath, { defaultValue: () => [], indent: 4 });
            const list = fileStore.get();
            if (!list || list.length === 0) continue;
            const filtered = list.filter(x => x.id !== id);
            if (filtered.length !== list.length) fileStore.set(filtered);
        }
    }

    if (activeJobs.has(id)) {
        activeJobs.get(id).stop();
        activeJobs.delete(id);
    }
}

function getList(accountIndex) {
    return loadData(accountIndex);
}

function stopAll() {
    for (const task of activeJobs.values()) {
        try {
            if (task && typeof task.stop === 'function') task.stop();
            if (task && typeof task.destroy === 'function') task.destroy();
        } catch {}
    }
    activeJobs.clear();
}

module.exports = { initialize, addTimedMsg, removeTimedMsg, getList, stopAll, close: stopAll };
