/**
 * utils/workerClient.js
 * Client Worker untuk mode embedded SV1.
 * Default: pakai worker lokal di dashboard yang sama: http://127.0.0.1:<PORT>/worker-api
 * Remote mode cuma aktif kalau WORKER_MODE=remote.
 */

const { fetch } = require('undici');

// PORT terpusat via utils/config.js (#27e) — satu default (2105).
const { PORT } = require('./config');
const LOCAL_WORKER_URL = (process.env.LOCAL_WORKER_URL || `http://127.0.0.1:${PORT}/worker-api`).replace(/\/$/, '');
const REMOTE_WORKER_URL = (process.env.WORKER_URL || '').replace(/\/$/, '');
const USE_REMOTE = String(process.env.WORKER_MODE || '').toLowerCase() === 'remote';

const WORKER_URL = USE_REMOTE ? REMOTE_WORKER_URL : LOCAL_WORKER_URL;
const DEFAULT_TIMEOUT_MS = 15_000;

if (USE_REMOTE && !REMOTE_WORKER_URL) console.warn('[WorkerClient] WORKER_MODE=remote tapi WORKER_URL kosong.');

function getWorkerSecret() {
    return process.env.WORKER_SECRET || '';
}

function isConfigured() {
    return Boolean(WORKER_URL && getWorkerSecret());
}

async function readJsonResponse(res) {
    const text = await res.text();
    try { return JSON.parse(text); }
    catch { return { success: false, error: text || `Worker returned ${res.status}` }; }
}

async function workerFetch(method, endpoint, body = null, timeoutMs = DEFAULT_TIMEOUT_MS) {
    const secret = getWorkerSecret();
    if (!WORKER_URL) {
        const err = new Error('Worker URL belum dikonfigurasi');
        err.statusCode = 503;
        throw err;
    }
    // Fail-closed saat eksekusi request (bukan sync throw saat module load):
    // tanpa WORKER_SECRET, request ke worker ditolak tegas.
    if (!secret) {
        const err = new Error(
            '[WorkerClient] WORKER_SECRET belum diset di environment (.env). '
            + 'Set nilai rahasia yang unik (mis. hasil `openssl rand -hex 32`) lalu restart.'
        );
        err.statusCode = 503;
        throw err;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);

    try {
        const res = await fetch(`${WORKER_URL}${endpoint}`, {
            method,
            signal: controller.signal,
            headers: {
                'Content-Type': 'application/json',
                'x-worker-key': secret,
            },
            ...(body !== null ? { body: JSON.stringify(body) } : {}),
        });

        const data = await readJsonResponse(res);
        if (!res.ok) {
            const err = new Error(data.error || `Worker returned ${res.status}`);
            err.status = res.status;
            err.endpoint = endpoint;
            err.data = data;
            throw err;
        }
        return data;
    } catch (err) {
        if (err.name === 'AbortError') throw new Error('Worker request timeout');
        throw err;
    } finally {
        clearTimeout(timer);
    }
}

async function getInfo() { return workerFetch('GET', '/'); }
async function getHealth() { return workerFetch('GET', '/health'); }

async function submitAudio(url, opts = {}) { return workerFetch('POST', '/jobs/audio', { url, ...opts }); }
async function submitVideo(url, opts = {}) { return workerFetch('POST', '/jobs/video', { url, ...opts }); }
async function submitMetadata(url) { return workerFetch('POST', '/jobs/metadata', { url }); }
async function submitScreenshot(url, opts = {}) { return workerFetch('POST', '/jobs/screenshot', { url, ...opts }); }
async function submitScrape(url, opts = {}) { return workerFetch('POST', '/jobs/scrape', { url, ...opts }); }
async function submitConvert(inputUrl, opts = {}) { return workerFetch('POST', '/jobs/convert', { inputUrl, ...opts }); }
async function submitCompress(url, opts = {}) { return workerFetch('POST', '/jobs/compress', { url, ...opts }); }
async function submitThumbnail(url, opts = {}) { return workerFetch('POST', '/jobs/thumbnail', { url, ...opts }); }
async function submitQr(text, opts = {}) { return workerFetch('POST', '/jobs/qr', { text, ...opts }); }
async function submitPdf(url, opts = {}) { return workerFetch('POST', '/jobs/pdf', { url, ...opts }); }
async function submitImginfo(url, opts = {}) { return workerFetch('POST', '/jobs/imginfo', { url, ...opts }); }
async function submitOcr(url, opts = {}) { return workerFetch('POST', '/jobs/ocr', { url, ...opts }); }
async function submitIplookup(target, opts = {}) { return workerFetch('POST', '/jobs/iplookup', { target, ...opts }); }
async function submitWhois(target, opts = {}) { return workerFetch('POST', '/jobs/whois', { target, ...opts }); }
async function submitDns(domain, opts = {}) { return workerFetch('POST', '/jobs/dns', { domain, ...opts }); }
async function submitYtplaylist(url, opts = {}) { return workerFetch('POST', '/jobs/ytplaylist', { url, ...opts }); }
async function submitGifmaker(url, opts = {}) { return workerFetch('POST', '/jobs/gifmaker', { url, ...opts }); }
async function submitHttpcheck(url, opts = {}) { return workerFetch('POST', '/jobs/httpcheck', { url, ...opts }); }
async function submitExtractlinks(url, opts = {}) { return workerFetch('POST', '/jobs/extractlinks', { url, ...opts }); }
async function submitHash(payload = {}) { return workerFetch('POST', '/jobs/hash', payload); }
async function submitRobots(url, opts = {}) { return workerFetch('POST', '/jobs/robots', { url, ...opts }); }
async function submitTextstats(payload = {}) { return workerFetch('POST', '/jobs/textstats', payload); }
async function submitUuid(opts = {}) { return workerFetch('POST', '/jobs/uuid', opts); }
async function submitBase64(mode, text, opts = {}) { return workerFetch('POST', '/jobs/base64', { mode, text, ...opts }); }
async function submitUrlcode(mode, text, opts = {}) { return workerFetch('POST', '/jobs/urlcode', { mode, text, ...opts }); }
async function submitJsonfmt(text, opts = {}) { return workerFetch('POST', '/jobs/jsonfmt', { text, ...opts }); }
async function submitRegex(pattern, flags, text) { return workerFetch('POST', '/jobs/regex', { pattern, flags, text }); }
async function submitColor(color) { return workerFetch('POST', '/jobs/color', { color }); }
async function submitTimestamp(value) { return workerFetch('POST', '/jobs/timestamp', { value }); }
async function submitSlugify(text) { return workerFetch('POST', '/jobs/slugify', { text }); }
async function submitPassword(opts = {}) { return workerFetch('POST', '/jobs/password', opts); }
async function submitHeaders(url) { return workerFetch('POST', '/jobs/headers', { url }); }
async function submitRedirects(url) { return workerFetch('POST', '/jobs/redirects', { url }); }
async function submitSslcert(domain) { return workerFetch('POST', '/jobs/sslcert', { domain }); }
async function submitOg(url) { return workerFetch('POST', '/jobs/og', { url }); }
async function submitFavicon(url) { return workerFetch('POST', '/jobs/favicon', { url }); }
async function submitSitemap(url) { return workerFetch('POST', '/jobs/sitemap', { url }); }
async function submitRss(url) { return workerFetch('POST', '/jobs/rss', { url }); }
async function submitMinify(payload = {}) { return workerFetch('POST', '/jobs/minify', payload); }
async function submitDiff(a, b) { return workerFetch('POST', '/jobs/diff', { a, b }); }
async function submitMime(url) { return workerFetch('POST', '/jobs/mime', { url }); }
async function submitEmails(payload = {}) { return workerFetch('POST', '/jobs/emails', payload); }
async function submitWordfreq(payload = {}) { return workerFetch('POST', '/jobs/wordfreq', payload); }
async function submitRobotscheck(url, opts = {}) { return workerFetch('POST', '/jobs/robotscheck', { url, ...opts }); }

const JOB_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

function validateJobId(jobId) {
    const id = String(jobId ?? '');
    if (!JOB_ID_RE.test(id)) {
        const err = new Error('Invalid jobId');
        err.statusCode = 400;
        throw err;
    }
    return encodeURIComponent(id);
}

async function getJob(jobId) { return workerFetch('GET', `/jobs/${validateJobId(jobId)}`); }
async function cancelJob(jobId) { return workerFetch('POST', `/jobs/${validateJobId(jobId)}/cancel`); }
async function deleteJob(jobId) { return workerFetch('DELETE', `/jobs/${validateJobId(jobId)}`); }
async function cleanupJobs() { return workerFetch('DELETE', '/jobs'); }
async function listJobs(filters = {}) {
    const params = new URLSearchParams();
    if (filters.status) params.set('status', filters.status);
    if (filters.type) params.set('type', filters.type);
    if (filters.limit) params.set('limit', String(filters.limit));
    const qs = params.toString() ? `?${params}` : '';
    return workerFetch('GET', `/jobs${qs}`);
}

async function pollJob(jobId, { intervalMs = 2_000, timeoutMs = 900_000 } = {}) {
    validateJobId(jobId);
    const deadline = Date.now() + timeoutMs;
    while (true) {
        const data = await getJob(jobId);
        const job = data.job;
        if (!job) throw new Error(`Job ${jobId} tidak ditemukan`);
        if (job.status === 'done') return job;
        if (job.status === 'failed') throw new Error(job.error || 'Job gagal');
        if (job.status === 'cancelled') throw new Error('Job dibatalkan');
        if (Date.now() > deadline) throw new Error('Polling timeout');
        await new Promise(r => setTimeout(r, intervalMs));
    }
}

module.exports = {
    isConfigured,
    workerUrl: WORKER_URL,
    getInfo, getHealth,
    submitAudio, submitVideo, submitMetadata, submitScreenshot, submitScrape,
    submitConvert, submitCompress, submitThumbnail, submitQr, submitPdf,
    submitImginfo, submitOcr, submitIplookup, submitWhois, submitDns,
    submitYtplaylist, submitGifmaker, submitHttpcheck, submitExtractlinks,
    submitHash, submitRobots, submitTextstats,
    submitUuid, submitBase64, submitUrlcode, submitJsonfmt, submitRegex,
    submitColor, submitTimestamp, submitSlugify, submitPassword,
    submitHeaders, submitRedirects, submitSslcert, submitOg, submitFavicon,
    submitSitemap, submitRss, submitMinify, submitDiff, submitMime,
    submitEmails, submitWordfreq, submitRobotscheck,
    getJob, listJobs, cancelJob, deleteJob, cleanupJobs, pollJob,
};
