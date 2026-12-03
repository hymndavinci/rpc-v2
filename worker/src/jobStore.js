/**
 * jobStore.js — in-memory store untuk semua jobs + running processes.
 * Singleton, di-require dari mana pun dapat instance yang sama.
 */

const { nanoid } = require('nanoid');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { atomicWriteJson } = require('../../utils/atomicJson');
const DATA_DIR = path.join(__dirname, '..', 'data');
const SNAPSHOT_FILE = path.join(DATA_DIR, 'jobs.json');

function safeMkdir() { try { fs.mkdirSync(DATA_DIR, { recursive: true }); } catch {} }
function saveSnapshot() {
    try {
        safeMkdir();
        atomicWriteJson(SNAPSHOT_FILE, Array.from(jobs.values()), 2);
    } catch {}
}

// ── Debounce snapshot (#7) ────────────────────────────────────────────────────
// Sebelumnya saveSnapshot() menulis ulang SELURUH array jobs (sync) di tiap
// mutasi — addLog() dipanggil per chunk stdout/stderr yt-dlp/ffmpeg, jadi satu
// job download = puluhan–ratusan penulisan ulang file sinkron di event loop.
// Sekarang mutasi hanya menjadwalkan flush 1,5 dtk (tulis terakhir menang).
// Crash di jendela debounce kehilangan log terakhir — dapat diterima, log job
// bukan data kritis. flushSnapshot() dipanggil di 'beforeExit' sebagai jaring
// pengaman saat proses keluar natural.
const SNAPSHOT_DEBOUNCE_MS = Number(process.env.JOB_SNAPSHOT_DEBOUNCE_MS || 1500);
let snapshotTimer = null;
function scheduleSnapshot() {
    if (snapshotTimer) return;
    snapshotTimer = setTimeout(() => {
        snapshotTimer = null;
        saveSnapshot();
    }, SNAPSHOT_DEBOUNCE_MS);
    if (typeof snapshotTimer.unref === 'function') snapshotTimer.unref();
}
function flushSnapshot() {
    if (snapshotTimer) {
        clearTimeout(snapshotTimer);
        snapshotTimer = null;
    }
    saveSnapshot();
}
process.once('beforeExit', () => { try { flushSnapshot(); } catch {} });
function loadSnapshot() {
    try {
        if (!fs.existsSync(SNAPSHOT_FILE)) return;
        const arr = JSON.parse(fs.readFileSync(SNAPSHOT_FILE, 'utf8'));
        if (!Array.isArray(arr)) return;
        const now = Date.now();
        for (const raw of arr) {
            if (!raw || !raw.id) continue;
            const job = { ...raw };
            // After process restart, old queued/processing jobs cannot continue.
            // Mark them failed instead of disappearing and causing GET /jobs/:id 404.
            if (job.status === 'queued' || job.status === 'processing') {
                job.status = 'failed';
                job.error = 'Worker restart saat job masih berjalan. Jalankan command ulang.';
                job.finishedAt = now;
            }
            jobs.set(job.id, job);
        }
    } catch {}
}

// Map<jobId, Job>
const jobs = new Map();

// Map<jobId, ChildProcess>
const processes = new Map();

// Queue: array of jobId (FIFO)
const queue = [];

let activeCount = 0;

// ── Types ─────────────────────────────────────────────────────────────────────

/**
 * @typedef {Object} Job
 * @property {string}   id
 * @property {string}   type        - 'audio' | 'video' | 'screenshot' | 'scrape' | 'metadata'
 * @property {'queued'|'processing'|'done'|'failed'|'cancelled'} status
 * @property {Object}   payload
 * @property {Object|null} result
 * @property {string|null} error
 * @property {string[]} logs        - max 100 baris
 * @property {number}   createdAt
 * @property {number|null} startedAt
 * @property {number|null} finishedAt
 * @property {string|null} callbackUrl  - webhook URL opsional per-job
 */

loadSnapshot();

// ── CRUD ──────────────────────────────────────────────────────────────────────

function create(type, payload, callbackUrl = null) {
    const id = nanoid(12);
    /** @type {Job} */
    const job = {
        id,
        type,
        status: 'queued',
        payload,
        result: null,
        error: null,
        logs: [],
        createdAt: Date.now(),
        startedAt: null,
        finishedAt: null,
        callbackUrl,
    };
    jobs.set(id, job);
    queue.push(id);
    scheduleSnapshot();
    return job;
}

function get(id) {
    return jobs.get(id) || null;
}

function getAll() {
    return Array.from(jobs.values()).sort((a, b) => b.createdAt - a.createdAt);
}

function patch(id, changes) {
    const job = jobs.get(id);
    if (!job) return null;
    const updated = { ...job, ...changes };
    jobs.set(id, updated);
    scheduleSnapshot();
    return updated;
}

function addLog(id, line) {
    const job = jobs.get(id);
    if (!job) return;
    const clean = String(line || '').trim();
    if (!clean) return;
    const logs = [...job.logs, clean.slice(0, 1_000)];
    if (logs.length > 100) logs.shift();
    jobs.set(id, { ...job, logs });
    scheduleSnapshot();
}

function remove(id) {
    jobs.delete(id);
    scheduleSnapshot();
}

// ── Process registry ──────────────────────────────────────────────────────────

function killProcessTree(child) {
    if (!child) return false;
    const pid = child.pid;
    if (typeof pid === 'number' && pid > 0) {
        if (process.platform === 'win32') {
            try {
                const killer = spawn('taskkill', ['/T', '/F', '/PID', String(pid)], {
                    stdio: 'ignore',
                    windowsHide: true,
                });
                if (typeof killer.unref === 'function') killer.unref();
                killer.on('error', () => {
                    try { child.kill('SIGKILL'); } catch {}
                });
                return true;
            } catch {
                try { child.kill('SIGKILL'); } catch {}
                return true;
            }
        }
        try {
            process.kill(-pid, 'SIGKILL');
            return true;
        } catch (err) {
            if (err && err.code === 'ESRCH') return false;
        }
    }
    try {
        child.kill('SIGKILL');
        return true;
    } catch {
        return false;
    }
}

function registerProcess(jobId, child) { processes.set(jobId, child); }
function unregisterProcess(jobId)      { processes.delete(jobId); }
function getProcess(jobId)             { return processes.get(jobId) || null; }
function killProcess(jobId) {
    const child = processes.get(jobId);
    processes.delete(jobId);
    if (!child) return false;
    return killProcessTree(child);
}

// ── AbortController & timeout registry ────────────────────────────────────────
// Setiap job processing punya AbortController dan timeoutTimer terdaftar agar
// cancel (/cancel) dan shutdown (stopAll) langsung membatalkan HTTP request
// aktif dan membersihkan timer 15 menit tanpa menunggu timeout selesai.
const abortControllers = new Map(); // Map<jobId, AbortController>
const timeoutTimers = new Map();    // Map<jobId, NodeJS.Timeout>

function registerAbortController(jobId, controller) {
    if (controller) abortControllers.set(jobId, controller);
    return controller;
}
function unregisterAbortController(jobId) { abortControllers.delete(jobId); }
function getAbortController(jobId)        { return abortControllers.get(jobId) || null; }
function getAbortSignal(jobId)            { return abortControllers.get(jobId)?.signal; }

function registerJobTimeout(jobId, timer) {
    clearJobTimeout(jobId);
    if (timer) timeoutTimers.set(jobId, timer);
}
function clearJobTimeout(jobId) {
    const timer = timeoutTimers.get(jobId);
    timeoutTimers.delete(jobId);
    if (timer) clearTimeout(timer);
}

function abortJob(jobId, reason) {
    const controller = abortControllers.get(jobId);
    abortControllers.delete(jobId);
    clearJobTimeout(jobId);
    if (controller && !controller.signal.aborted) {
        try {
            controller.abort(reason || new Error('Job dibatalkan'));
        } catch {}
        return true;
    }
    return false;
}

// ── Browser registry (#9) ─────────────────────────────────────────────────────
// Playwright context per job (bukan browser — browser dipakai bersama/pool,
// lihat worker/src/runner/base.js getSharedBrowser). Cancel/timeout menutup
// context ini, sehingga await yang menggantung di handler (goto, waitFor,
// screenshot) langsung reject dan slot worker terbebas.
const browsers = new Map(); // Map<jobId, { close: () => Promise }>

function registerBrowser(jobId, closable) { if (closable) browsers.set(jobId, closable); }
function unregisterBrowser(jobId)         { browsers.delete(jobId); }
function getBrowser(jobId)                { return browsers.get(jobId) || null; }
async function closeBrowser(jobId) {
    const target = browsers.get(jobId);
    browsers.delete(jobId);
    if (!target) return false;
    try {
        if (typeof target.close === 'function') await target.close();
        return true;
    } catch (_) {
        return false;
    }
}

// ── Queue helpers ─────────────────────────────────────────────────────────────

function dequeue()          { return queue.shift() || null; }
function removeFromQueue(jobId) {
    let removed = false;
    for (let i = queue.length - 1; i >= 0; i--) {
        if (queue[i] === jobId) {
            queue.splice(i, 1);
            removed = true;
        }
    }
    return removed;
}
function queueLength()      { return queue.length; }
function incActive()        { activeCount++; }
function decActive()        { if (activeCount > 0) activeCount--; }
function getActive()        { return activeCount; }

// ── Cleanup ───────────────────────────────────────────────────────────────────

function cleanup(maxAgeMs) {
    const now = Date.now();
    let count = 0;
    for (const [id, job] of jobs) {
        if (job.finishedAt && now - job.finishedAt > maxAgeMs) {
            jobs.delete(id);
            count++;
        }
    }
    if (count > 0) scheduleSnapshot();
    return count;
}

// ── Stats ─────────────────────────────────────────────────────────────────────

function stats() {
    const all = Array.from(jobs.values());
    return {
        total:      all.length,
        queued:     all.filter(j => j.status === 'queued').length,
        processing: all.filter(j => j.status === 'processing').length,
        done:       all.filter(j => j.status === 'done').length,
        failed:     all.filter(j => j.status === 'failed').length,
        cancelled:  all.filter(j => j.status === 'cancelled').length,
        active:     activeCount,
        waiting:    queue.length,
    };
}

// ── Shutdown ──────────────────────────────────────────────────────────────────

async function stopAll() {
    queue.length = 0;
    const shutdownErr = new Error('Worker shutting down');

    for (const jobId of Array.from(abortControllers.keys())) {
        abortJob(jobId, shutdownErr);
    }
    for (const jobId of Array.from(timeoutTimers.keys())) {
        clearJobTimeout(jobId);
    }
    for (const jobId of Array.from(processes.keys())) {
        killProcess(jobId);
    }

    const browserClosures = [];
    for (const jobId of Array.from(browsers.keys())) {
        browserClosures.push(closeBrowser(jobId));
    }
    if (browserClosures.length > 0) {
        await Promise.allSettled(browserClosures);
    }

    try { flushSnapshot(); } catch {}
}

module.exports = {
    create, get, getAll, patch, addLog, remove,
    registerProcess, unregisterProcess, getProcess, killProcess, killProcessTree,
    registerAbortController, unregisterAbortController, getAbortController, getAbortSignal, abortJob,
    registerJobTimeout, clearJobTimeout,
    registerBrowser, unregisterBrowser, getBrowser, closeBrowser,
    stopAll,
    flushSnapshot, scheduleSnapshot,
    dequeue, removeFromQueue, queueLength, incActive, decActive, getActive,
    cleanup, stats,
};