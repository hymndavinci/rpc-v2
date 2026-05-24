/**
 * Hymn+ Uptime Monitor
 * Tracks uptime of URLs / internal services
 */

const fs = require('fs');
const path = require('path');
const { fetch } = require('undici');
const { atomicWriteJson } = require('./utils/atomicJson');

const DATA_PATH = path.join(__dirname, 'data', 'uptime-monitors.json');
const MAX_HISTORY = 30; // keep last 30 checks per monitor

// ─── Persistence ─────────────────────────────────────────────────────────────

function ensureDataDir() {
    const dir = path.dirname(DATA_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

function loadData() {
    ensureDataDir();
    if (!fs.existsSync(DATA_PATH)) return { monitors: [] };
    try {
        return JSON.parse(fs.readFileSync(DATA_PATH, 'utf8'));
    } catch {
        return { monitors: [] };
    }
}

function saveData(data) {
    ensureDataDir();
    atomicWriteJson(DATA_PATH, data, 2);
}

// ─── Check Logic ──────────────────────────────────────────────────────────────

async function checkMonitor(monitor) {
    const start = Date.now();
    try {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10000);

        const res = await fetch(monitor.url, {
            method: 'GET',
            signal: controller.signal,
            headers: { 'User-Agent': 'Hymn+/1.0 UptimeMonitor' }
        });
        clearTimeout(timeout);

        const ms = Date.now() - start;
        const ok = res.status >= 200 && res.status < 400;

        return {
            ts: Date.now(),
            status: ok ? 'up' : 'down',
            ms,
            code: res.status
        };
    } catch (e) {
        return {
            ts: Date.now(),
            status: 'down',
            ms: Date.now() - start,
            code: 0,
            error: e.message?.slice(0, 80)
        };
    }
}

// ─── Public API ───────────────────────────────────────────────────────────────

function getMonitors() {
    return loadData().monitors;
}

function addMonitor(name, url, interval = 60) {
    const data = loadData();
    const id = `mon_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    data.monitors.push({
        id,
        name: String(name).slice(0, 60),
        url: String(url).slice(0, 300),
        interval: Math.max(30, Math.min(3600, parseInt(interval) || 60)),
        history: [],
        createdAt: Date.now()
    });
    saveData(data);
    return id;
}

function removeMonitor(id) {
    const data = loadData();
    data.monitors = data.monitors.filter(m => m.id !== id);
    saveData(data);
}

async function pingMonitor(id) {
    const data = loadData();
    const monitor = data.monitors.find(m => m.id === id);
    if (!monitor) throw new Error('Monitor not found');

    const result = await checkMonitor(monitor);
    monitor.history.unshift(result);
    if (monitor.history.length > MAX_HISTORY) monitor.history = monitor.history.slice(0, MAX_HISTORY);
    monitor.lastCheck = result;
    saveData(data);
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
        lastMs: monitor.history[0]?.ms || null,
        lastCode: monitor.history[0]?.code || null,
        lastTs: monitor.history[0]?.ts || null
    };
}

// ─── Background Scheduler ─────────────────────────────────────────────────────

let schedulerRunning = false;
const timers = new Map();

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
            if (!timers.has(monitor.id)) {
                // Initial check
                pingMonitor(monitor.id).catch(() => {});

                const t = setInterval(() => {
                    pingMonitor(monitor.id).catch(() => {});
                }, monitor.interval * 1000);
                timers.set(monitor.id, t);
            }
        }
    }

    scheduleAll();
    // Re-sync every 5 min to pick up added/removed monitors
    setInterval(scheduleAll, 5 * 60 * 1000);
}

module.exports = { getMonitors, addMonitor, removeMonitor, pingMonitor, getStats, startScheduler };