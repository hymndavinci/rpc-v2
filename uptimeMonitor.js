/**
 * bunnyjellycat Uptime Monitor
 * Tracks uptime of URLs / internal services
 */

const fs = require('fs');
const path = require('path');
const { fetch, Agent } = require('undici');
const { getStore } = require('./utils/jsonStore');
const { assertPublicHttpUrl, safeDnsLookup } = require('./worker/src/urlGuard');

const DATA_PATH = path.join(__dirname, 'data', 'uptime-monitors.json');
const MAX_HISTORY = 30; // keep last 30 checks per monitor
const MAX_REDIRECTS = 5;
let safeDispatcher = null;

function getSafeDispatcher() {
    if (!safeDispatcher) {
        safeDispatcher = new Agent({ connect: { lookup: safeDnsLookup } });
    }
    return safeDispatcher;
}

// ─── Persistence ─────────────────────────────────────────────────────────────
// Cache in-memory + debounce flush via jsonStore (#21). Ping monitor yang
// berjalan tiap interval tidak lagi membaca/menulis ulang file per cek.

function ensureDataDir() {
    const dir = path.dirname(DATA_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

const store = getStore(DATA_PATH, {
    defaultValue: () => ({ monitors: [] }),
    indent: 2,
    normalize: (data) => {
        if (!data || typeof data !== 'object') return { monitors: [] };
        if (!Array.isArray(data.monitors)) data.monitors = [];
        return data;
    },
});

function loadData() {
    ensureDataDir();
    return store.get();
}

function saveData(data) {
    ensureDataDir();
    store.set(data);
}

// ─── Check Logic ──────────────────────────────────────────────────────────────

async function checkMonitor(monitor) {
    const start = Date.now();
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10000);
    if (typeof timeout.unref === 'function') timeout.unref();
    try {
        let currentUrl = await assertPublicHttpUrl(monitor.url, 'url');
        for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
            const res = await fetch(currentUrl, {
                method: 'GET',
                redirect: 'manual',
                dispatcher: getSafeDispatcher(),
                signal: controller.signal,
                headers: { 'User-Agent': 'bunnyjellycat/1.0 UptimeMonitor' },
            });

            const location = res.headers.get('location');
            const isRedirect = res.status >= 300 && res.status < 400 && location;
            await res.body?.cancel?.().catch(() => {});

            if (!isRedirect) {
                const ms = Date.now() - start;
                const ok = res.status >= 200 && res.status < 400;
                return {
                    ts: Date.now(),
                    status: ok ? 'up' : 'down',
                    ms,
                    code: res.status,
                };
            }

            if (hop >= MAX_REDIRECTS) {
                throw new Error(`Too many redirects (${MAX_REDIRECTS})`);
            }

            const nextUrl = new URL(location, currentUrl).toString();
            currentUrl = await assertPublicHttpUrl(nextUrl, 'redirect location');
        }

        throw new Error('Invalid redirect loop');
    } catch (e) {
        return {
            ts: Date.now(),
            status: 'down',
            ms: Date.now() - start,
            code: 0,
            error: e.message?.slice(0, 80),
        };
    } finally {
        clearTimeout(timeout);
    }
}

// ─── Public API ───────────────────────────────────────────────────────────────

function getMonitors() {
    return loadData().monitors;
}

async function addMonitor(name, url, interval = 60) {
    const safeUrl = await assertPublicHttpUrl(url, 'url');
    const id = `mon_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const monitor = {
        id,
        name: String(name).slice(0, 60),
        url: String(safeUrl).slice(0, 300),
        interval: Math.max(30, Math.min(3600, parseInt(interval, 10) || 60)),
        history: [],
        createdAt: Date.now()
    };
    ensureDataDir();
    store.update((data) => {
        data.monitors.push(monitor);
    });
    if (schedulerRunning) {
        scheduleMonitor(monitor);
    }
    return id;
}

function removeMonitor(id) {
    const t = timers.get(id);
    if (t) {
        clearInterval(t);
        timers.delete(id);
    }
    ensureDataDir();
    store.update((data) => {
        data.monitors = data.monitors.filter(m => m.id !== id);
    });
}

async function pingMonitor(id) {
    const data = loadData();
    const existing = data.monitors.find(m => m.id === id);
    if (!existing) throw new Error('Monitor not found');

    const target = { id: existing.id, url: existing.url };
    const result = await checkMonitor(target);

    ensureDataDir();
    store.update((d) => {
        const m = d.monitors.find(x => x.id === id);
        if (!m) return;
        if (!Array.isArray(m.history)) m.history = [];
        m.history.unshift(result);
        if (m.history.length > MAX_HISTORY) m.history = m.history.slice(0, MAX_HISTORY);
        m.lastCheck = result;
    });
    return result;
}

function getStats(monitor) {
    if (!monitor.history || monitor.history.length === 0) {
        return { uptime: null, avgMs: null, lastStatus: 'unknown' };
    }
    const up = monitor.history.filter(h => h.status === 'up').length;
    const avgMs = Math.round(monitor.history.reduce((a, h) => a + h.ms, 0) / monitor.history.length);
    return {
        uptime: Math.round((up / monitor.history.length) * 1000) / 10, // one decimal
        avgMs,
        lastStatus: monitor.history[0]?.status || 'unknown',
        lastMs: monitor.history[0]?.ms ?? null,
        lastCode: monitor.history[0]?.code || null,
        lastTs: monitor.history[0]?.ts || null
    };
}

// ─── Background Scheduler ─────────────────────────────────────────────────────

let schedulerRunning = false;
let syncTimer = null;
const timers = new Map();

function scheduleMonitor(monitor) {
    if (!monitor || timers.has(monitor.id)) return;
    // Initial check
    pingMonitor(monitor.id).catch(() => {});

    const safeInterval = Math.max(30, Math.min(3600, parseInt(monitor.interval, 10) || 60));
    const t = setInterval(() => {
        pingMonitor(monitor.id).catch(() => {});
    }, safeInterval * 1000);
    if (typeof t.unref === 'function') t.unref();
    timers.set(monitor.id, t);
}

function startScheduler() {
    if (schedulerRunning) return;
    schedulerRunning = true;

    function scheduleAll() {
        const data = loadData();
        const ids = new Set(data.monitors.map(m => m.id));

        // Clear removed monitors
        for (const [id, t] of timers) {
            if (!ids.has(id)) { clearInterval(t); timers.delete(id); }
        }

        // Schedule new / existing
        for (const monitor of data.monitors) {
            scheduleMonitor(monitor);
        }
    }

    scheduleAll();
    // Re-sync every 5 min to pick up added/removed monitors
    if (syncTimer) clearInterval(syncTimer);
    syncTimer = setInterval(scheduleAll, 5 * 60 * 1000);
    if (typeof syncTimer.unref === 'function') syncTimer.unref();
}

async function close() {
    schedulerRunning = false;
    if (syncTimer) {
        clearInterval(syncTimer);
        syncTimer = null;
    }
    for (const t of timers.values()) {
        clearInterval(t);
    }
    timers.clear();
    if (safeDispatcher) {
        const dispatcher = safeDispatcher;
        safeDispatcher = null;
        if (typeof dispatcher.close === 'function') {
            try { await dispatcher.close(); } catch {}
        } else if (typeof dispatcher.destroy === 'function') {
            try { await dispatcher.destroy(); } catch {}
        }
    }
}

module.exports = { getMonitors, addMonitor, removeMonitor, pingMonitor, getStats, startScheduler, stopAll: close, close };