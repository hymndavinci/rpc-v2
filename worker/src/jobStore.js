/**
 * jobStore.js — in-memory store untuk semua jobs + running processes.
 * Singleton, di-require dari mana pun dapat instance yang sama.
 */

const { nanoid } = require('nanoid');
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

function registerProcess(jobId, child) { processes.set(jobId, child); }
function unregisterProcess(jobId)      { processes.delete(jobId); }
function getProcess(jobId)             { return processes.get(jobId) || null; }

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

module.exports = {
    create, get, getAll, patch, addLog, remove,
    registerProcess, unregisterProcess, getProcess,
    registerBrowser, unregisterBrowser, getBrowser, closeBrowser,
    flushSnapshot, scheduleSnapshot,
    dequeue, removeFromQueue, queueLength, incActive, decActive, getActive,
    cleanup, stats,
};