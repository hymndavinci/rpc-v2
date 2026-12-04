/**
 * routes.js — semua route Express.
 * v2.1 — tambah: convert, compress, thumbnail, qr, pdf, imginfo, ocr,
 *                iplookup, whois, dns, ytplaylist, gifmaker
 */

const express = require('express');
const fs      = require('fs');
const os      = require('os');
const path    = require('path');

const cfg      = require('./config');
const store    = require('./jobStore');
const runner   = require('./runner');
const { signFileUrl } = require('./fileAuth');
const { requireAuth, requireUrl, requireOptionalUrl } = require('./middleware');

const router = express.Router();

// Batas antrean worker (#9): tolak submit baru bila antrean menunggu sudah
// > 50 job. Tanpa batas, banjir submit menumpuk job di memori tanpa henti.
const MAX_QUEUE_LENGTH = Number(process.env.WORKER_MAX_QUEUE || 50);

// Tolak submit job baru (POST /jobs/<type>) bila antrean penuh. Route lain
// (GET, cancel POST /jobs/:id/cancel, DELETE) tidak dibatasi.
router.use('/jobs', (req, res, next) => {
    if (req.method !== 'POST') return next();
    const segments = req.path.split('/').filter(Boolean);
    if (segments.length !== 1) return next(); // bukan route submit (/jobs/<type>)
    if (store.queueLength() > MAX_QUEUE_LENGTH) {
        return res.status(429).json({
            success: false,
            error: `Antrean worker penuh (${store.queueLength()} menunggu, maks ${MAX_QUEUE_LENGTH}). Coba lagi nanti.`,
            queued: store.queueLength(),
        });
    }
    next();
});

function submitJob(type, payload, callbackUrl) {
    const job = store.create(type, payload, callbackUrl || null);
    runner.processQueue();
    return job;
}

function recoverScreenshotJobFromOutput(id) {
    try {
        const files = fs.readdirSync(cfg.OUTPUT_DIR)
            .filter(f => f.endsWith(`-${id}.png`))
            .map(f => {
                const fp = path.join(cfg.OUTPUT_DIR, f);
                const st = fs.statSync(fp);
                return { fileName: f, mtimeMs: st.mtimeMs, size: st.size };
            })
            .sort((a, b) => b.mtimeMs - a.mtimeMs);

        const hit = files[0];
        if (!hit || hit.size < 1024) return null;
        return {
            id,
            type: 'screenshot',
            status: 'done',
            payload: {},
            result: {
                fileName: hit.fileName,
                // #11: URL file harus bertanda tangan (seperti fileUrl()
                // di runner/base.js) agar bisa diunduh bot tanpa 401.
                fileUrl: signFileUrl(`${cfg.PUBLIC_URL}/files/${encodeURIComponent(hit.fileName)}`),
                sizeMb: Number((hit.size / 1024 / 1024).toFixed(2)),
                recovered: true,
            },
            error: null,
            logs: ['Recovered from output file because job store entry was missing.'],
            createdAt: Date.now(),
            startedAt: null,
            finishedAt: Date.now(),
            callbackUrl: null,
        };
    } catch (_) {
        return null;
    }
}

// ── Info & Health (protected) ─────────────────────────────────────────────────

router.get('/', requireAuth, (req, res) => {
    res.json({
        success: true,
        service: 'bunnyjellycat Worker API',
        version: '2.2.0',
        status: 'online',
        publicUrl: cfg.PUBLIC_URL,
        jobTypes: ['audio','video','metadata','screenshot','scrape','convert','compress','thumbnail','qr','pdf','imginfo','ocr','iplookup','whois','dns','ytplaylist','gifmaker','httpcheck','extractlinks','hash','robots','textstats'],
    });
});

// Cache hasil walk direktori output (#23b): /health dipoll tiap 4 dtk dan
// sebelumnya me-walk seluruh worker/outputs (readdir + stat per file, sync)
// di tiap panggilan. Walk di-cache 30 dtk; memori/uptime/antrean tetap live.
const HEALTH_DISK_CACHE_TTL_MS = 30_000;
let healthDiskCache = { at: 0, usedMb: 0 };

router.get('/health', requireAuth, (req, res) => {
    const mem = process.memoryUsage();
    const now = Date.now();
    let diskUsedMb = healthDiskCache.usedMb;
    if (now - healthDiskCache.at > HEALTH_DISK_CACHE_TTL_MS) {
        diskUsedMb = 0;
        try {
            const files = fs.readdirSync(cfg.OUTPUT_DIR);
            for (const f of files) {
                try { diskUsedMb += fs.statSync(path.join(cfg.OUTPUT_DIR, f)).size / 1024 / 1024; } catch {}
            }
        } catch {}
        healthDiskCache = { at: now, usedMb: diskUsedMb };
    }
    res.json({
        success: true, status: 'online',
        uptime: Math.floor(process.uptime()),
        memory: { heapUsedMb: Number((mem.heapUsed/1024/1024).toFixed(1)), heapTotalMb: Number((mem.heapTotal/1024/1024).toFixed(1)), rssMb: Number((mem.rss/1024/1024).toFixed(1)) },
        system: { platform: os.platform(), cpus: os.cpus().length, freeMemMb: Number((os.freemem()/1024/1024).toFixed(1)) },
        storage: { outputDir: cfg.OUTPUT_DIR, usedMb: Number(diskUsedMb.toFixed(1)), maxFileMb: cfg.MAX_FILE_SIZE_MB },
        queue: store.stats(),
    });
});

// ── Job submission (protected) ────────────────────────────────────────────────

router.post('/jobs/audio', requireAuth, requireUrl, (req, res) => {
    const { url, audioFormat, audioQuality, callbackUrl } = req.body;
    const job = submitJob('audio', { url, audioFormat, audioQuality }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

router.post('/jobs/video', requireAuth, requireUrl, (req, res) => {
    const { url, format, quality, callbackUrl } = req.body;
    const job = submitJob('video', { url, format, quality }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

router.post('/jobs/metadata', requireAuth, requireUrl, (req, res) => {
    const { url, callbackUrl } = req.body;
    const job = submitJob('metadata', { url }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

router.post('/jobs/screenshot', requireAuth, requireUrl, (req, res) => {
    const {
        url,
        fullPage,
        width,
        height,
        waitFor,
        waitForSelector,
        delay,
        cacheBust,
        noCache,
        imageCacheTtl,
        scroll,
        callbackUrl,
    } = req.body;

    const job = submitJob('screenshot', {
        url,
        fullPage,
        width,
        height,
        waitFor,
        waitForSelector,
        delay,
        cacheBust,
        noCache,
        imageCacheTtl,
        scroll,
    }, callbackUrl);

    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

router.post('/jobs/scrape', requireAuth, requireUrl, (req, res) => {
    const { url, selector, callbackUrl } = req.body;
    const job = submitJob('scrape', { url, selector }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

// convert — ubah format file audio/video
router.post('/jobs/convert', requireAuth, requireOptionalUrl('inputUrl'), (req, res) => {
    const { inputUrl, outputFormat, videoBitrate, audioBitrate, callbackUrl } = req.body;
    if (!inputUrl) return res.status(400).json({ success: false, error: 'inputUrl wajib diisi' });
    const job = submitJob('convert', { inputUrl, outputFormat, videoBitrate, audioBitrate }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

// compress — compress video untuk Discord
router.post('/jobs/compress', requireAuth, requireUrl, (req, res) => {
    const { url, crf, maxHeight, format, callbackUrl } = req.body;
    const job = submitJob('compress', { url, crf, maxHeight, format }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

// thumbnail — extract thumbnail dari video
router.post('/jobs/thumbnail', requireAuth, requireUrl, (req, res) => {
    const { url, callbackUrl } = req.body;
    const job = submitJob('thumbnail', { url }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

// qr — generate QR code
router.post('/jobs/qr', requireAuth, (req, res) => {
    const { text, size, callbackUrl } = req.body;
    if (!text) return res.status(400).json({ success: false, error: 'text wajib diisi' });
    const job = submitJob('qr', { text, size }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

// pdf — convert halaman web ke PDF
router.post('/jobs/pdf', requireAuth, requireUrl, (req, res) => {
    const { url, width, height, format, landscape, callbackUrl } = req.body;
    const job = submitJob('pdf', { url, width, height, format, landscape }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

// imginfo — metadata gambar
router.post('/jobs/imginfo', requireAuth, requireUrl, (req, res) => {
    const { url, callbackUrl } = req.body;
    const job = submitJob('imginfo', { url }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

// ocr — extract teks dari gambar
router.post('/jobs/ocr', requireAuth, requireUrl, (req, res) => {
    const { url, lang, callbackUrl } = req.body;
    const job = submitJob('ocr', { url, lang }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

// iplookup — geolocation IP/domain
router.post('/jobs/iplookup', requireAuth, (req, res) => {
    const { target, callbackUrl } = req.body;
    if (!target) return res.status(400).json({ success: false, error: 'target wajib diisi' });
    const job = submitJob('iplookup', { target }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

// whois — WHOIS lookup
router.post('/jobs/whois', requireAuth, (req, res) => {
    const { target, callbackUrl } = req.body;
    if (!target) return res.status(400).json({ success: false, error: 'target wajib diisi' });
    const job = submitJob('whois', { target }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

// dns — DNS lookup
router.post('/jobs/dns', requireAuth, (req, res) => {
    const { domain, types, type, callbackUrl } = req.body;
    if (!domain) return res.status(400).json({ success: false, error: 'domain wajib diisi' });
    const resolvedTypes = (types !== undefined && types !== null && types !== '')
        ? types
        : ((type !== undefined && type !== null && type !== '') ? type : undefined);
    const job = submitJob('dns', { domain, types: resolvedTypes }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

// ytplaylist — download playlist YouTube
router.post('/jobs/ytplaylist', requireAuth, requireUrl, (req, res) => {
    const { url, audioOnly, audioFormat, format, limit, callbackUrl } = req.body;
    const job = submitJob('ytplaylist', { url, audioOnly, audioFormat, format, limit }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

// gifmaker — video clip jadi GIF
router.post('/jobs/gifmaker', requireAuth, requireUrl, (req, res) => {
    const { url, startTime, duration, fps, width, callbackUrl } = req.body;
    const job = submitJob('gifmaker', { url, startTime, duration, fps, width }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});


// httpcheck — cek status website, redirect, response time, security headers
router.post('/jobs/httpcheck', requireAuth, requireUrl, (req, res) => {
    const { url, method, timeoutMs, callbackUrl } = req.body;
    const job = submitJob('httpcheck', { url, method, timeoutMs }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

// extractlinks — ambil semua link dari halaman
router.post('/jobs/extractlinks', requireAuth, requireUrl, (req, res) => {
    const { url, limit, callbackUrl } = req.body;
    const job = submitJob('extractlinks', { url, limit }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

// hash — hash text atau file URL
router.post('/jobs/hash', requireAuth, requireOptionalUrl('url'), (req, res) => {
    const { text, url, maxMb, callbackUrl } = req.body;
    if (!text && !url) return res.status(400).json({ success: false, error: 'text atau url wajib diisi' });
    const job = submitJob('hash', { text, url, maxMb }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

// robots — cek robots.txt + sitemap
router.post('/jobs/robots', requireAuth, requireUrl, (req, res) => {
    const { url, callbackUrl } = req.body;
    const job = submitJob('robots', { url }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

// textstats — hitung statistik teks atau teks halaman
router.post('/jobs/textstats', requireAuth, requireOptionalUrl('url'), (req, res) => {
    const { text, url, callbackUrl } = req.body;
    if (!text && !url) return res.status(400).json({ success: false, error: 'text atau url wajib diisi' });
    const job = submitJob('textstats', { text, url }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});


// uuid — generate UUID v4
router.post('/jobs/uuid', requireAuth, (req, res) => {
    const { count, callbackUrl } = req.body;
    const job = submitJob('uuid', { count }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

// base64 encode/decode
router.post('/jobs/base64', requireAuth, (req, res) => {
    const { mode, text, callbackUrl } = req.body;
    if (!text) return res.status(400).json({ success: false, error: 'text wajib diisi' });
    const job = submitJob('base64', { mode, text }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

router.post('/jobs/urlcode', requireAuth, (req, res) => {
    const { mode, text, callbackUrl } = req.body;
    if (!text) return res.status(400).json({ success: false, error: 'text wajib diisi' });
    const job = submitJob('urlcode', { mode, text }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

router.post('/jobs/jsonfmt', requireAuth, (req, res) => {
    const { text, minify, callbackUrl } = req.body;
    if (!text) return res.status(400).json({ success: false, error: 'json text wajib diisi' });
    const job = submitJob('jsonfmt', { text, minify }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

router.post('/jobs/regex', requireAuth, (req, res) => {
    const { pattern, flags, text, callbackUrl } = req.body;
    if (!pattern || !text) return res.status(400).json({ success: false, error: 'pattern dan text wajib diisi' });
    const job = submitJob('regex', { pattern, flags, text }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

router.post('/jobs/color', requireAuth, (req, res) => {
    const { color, callbackUrl } = req.body;
    if (!color) return res.status(400).json({ success: false, error: 'color wajib diisi' });
    const job = submitJob('color', { color }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

router.post('/jobs/timestamp', requireAuth, (req, res) => {
    const { value, callbackUrl } = req.body;
    const job = submitJob('timestamp', { value }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

router.post('/jobs/slugify', requireAuth, (req, res) => {
    const { text, callbackUrl } = req.body;
    if (!text) return res.status(400).json({ success: false, error: 'text wajib diisi' });
    const job = submitJob('slugify', { text }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

router.post('/jobs/password', requireAuth, (req, res) => {
    const { length, count, callbackUrl } = req.body;
    const job = submitJob('password', { length, count }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

router.post('/jobs/headers', requireAuth, requireUrl, (req, res) => {
    const { url, callbackUrl } = req.body;
    const job = submitJob('headers', { url }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

router.post('/jobs/redirects', requireAuth, requireUrl, (req, res) => {
    const { url, callbackUrl } = req.body;
    const job = submitJob('redirects', { url }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

router.post('/jobs/sslcert', requireAuth, (req, res) => {
    const { domain, callbackUrl } = req.body;
    if (!domain) return res.status(400).json({ success: false, error: 'domain wajib diisi' });
    const job = submitJob('sslcert', { domain }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

router.post('/jobs/og', requireAuth, requireUrl, (req, res) => {
    const { url, callbackUrl } = req.body;
    const job = submitJob('og', { url }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

router.post('/jobs/favicon', requireAuth, requireUrl, (req, res) => {
    const { url, callbackUrl } = req.body;
    const job = submitJob('favicon', { url }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

router.post('/jobs/sitemap', requireAuth, requireUrl, (req, res) => {
    const { url, callbackUrl } = req.body;
    const job = submitJob('sitemap', { url }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

router.post('/jobs/rss', requireAuth, requireUrl, (req, res) => {
    const { url, callbackUrl } = req.body;
    const job = submitJob('rss', { url }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

router.post('/jobs/minify', requireAuth, requireOptionalUrl('url'), (req, res) => {
    const { kind, text, url, callbackUrl } = req.body;
    if (!text && !url) return res.status(400).json({ success: false, error: 'text atau url wajib diisi' });
    const job = submitJob('minify', { kind, text, url }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

router.post('/jobs/diff', requireAuth, (req, res) => {
    const { a, b, callbackUrl } = req.body;
    const job = submitJob('diff', { a, b }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

router.post('/jobs/mime', requireAuth, requireUrl, (req, res) => {
    const { url, callbackUrl } = req.body;
    const job = submitJob('mime', { url }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

router.post('/jobs/emails', requireAuth, requireOptionalUrl('url'), (req, res) => {
    const { text, url, callbackUrl } = req.body;
    if (!text && !url) return res.status(400).json({ success: false, error: 'text atau url wajib diisi' });
    const job = submitJob('emails', { text, url }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

router.post('/jobs/wordfreq', requireAuth, requireOptionalUrl('url'), (req, res) => {
    const { text, url, limit, callbackUrl } = req.body;
    if (!text && !url) return res.status(400).json({ success: false, error: 'text atau url wajib diisi' });
    const job = submitJob('wordfreq', { text, url, limit }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

router.post('/jobs/robotscheck', requireAuth, requireUrl, (req, res) => {
    const { url, path, userAgent, callbackUrl } = req.body;
    const job = submitJob('robotscheck', { url, path, userAgent }, callbackUrl);
    res.json({ success: true, jobId: job.id, statusUrl: `/jobs/${job.id}` });
});

// ── Job management ────────────────────────────────────────────────────────────

router.get('/jobs', requireAuth, (req, res) => {
    const { status, type, limit = 100 } = req.query;
    let list = store.getAll();
    if (status) list = list.filter(j => j.status === status);
    if (type)   list = list.filter(j => j.type   === type);
    // #16: clamp limit maks 100 (?limit=100000 sebelumnya mengembalikan semua
    // job beserta log-nya — payload MB-an tiap poll 4 dtk). Log tidak
    // disertakan di list; klien yang butuh log memakai GET /jobs/:id.
    const clampedLimit = Math.max(1, Math.min(100, Number(limit) || 100));
    list = list.slice(0, clampedLimit).map(({ logs: _logs, ...job }) => job);
    res.json({ success: true, count: list.length, jobs: list });
});

router.get('/jobs/:id', requireAuth, (req, res) => {
    const job = store.get(req.params.id) || recoverScreenshotJobFromOutput(req.params.id);
    if (!job) return res.status(404).json({ success: false, error: 'Job tidak ditemukan' });
    res.json({ success: true, job });
});

router.post('/jobs/:id/cancel', requireAuth, (req, res) => {
    const job = store.get(req.params.id);
    if (!job) return res.status(404).json({ success: false, error: 'Job tidak ditemukan' });
    if (job.status === 'done' || job.status === 'failed')
        return res.status(400).json({ success: false, error: `Job sudah ${job.status}, tidak bisa dicancel` });
    if (job.status === 'queued' && typeof store.removeFromQueue === 'function') {
        store.removeFromQueue(job.id);
    }
    // Patch status dulu supaya rejection sinkron dari abort/kill melihat status
    // 'cancelled' di dispatch.js dan tidak menimpanya menjadi 'failed'.
    store.patch(job.id, { status: 'cancelled', finishedAt: Date.now() });
    if (typeof store.abortJob === 'function') {
        store.abortJob(job.id, new Error('Job dibatalkan'));
    }
    if (typeof store.killProcess === 'function') {
        store.killProcess(job.id);
    } else {
        const child = store.getProcess(job.id);
        if (child) {
            try { child.kill('SIGKILL'); } catch {}
            store.unregisterProcess(job.id);
        }
    }
    // #9: tutup juga context Playwright job ini — sebelumnya cancel hanya
    // mengubah label untuk job screenshot/scrape (browser tidak terdaftar).
    if (typeof store.closeBrowser === 'function') {
        Promise.resolve(store.closeBrowser(job.id)).catch(() => {});
    }
    res.json({ success: true, message: 'Job dibatalkan' });
});

router.delete('/jobs/:id', requireAuth, (req, res) => {
    const job = store.get(req.params.id);
    if (!job) return res.status(404).json({ success: false, error: 'Job tidak ditemukan' });
    if (job.status === 'processing')
        return res.status(400).json({ success: false, error: 'Tidak bisa hapus job yang sedang berjalan' });
    if (job.result && job.result.fileName) {
        const filePath = path.join(cfg.OUTPUT_DIR, job.result.fileName);
        try { if (fs.existsSync(filePath)) fs.unlinkSync(filePath); } catch {}
    }
    // ytplaylist bisa punya banyak file
    if (job.result && job.result.files) {
        for (const f of job.result.files) {
            const fp = path.join(cfg.OUTPUT_DIR, f.fileName);
            try { if (fs.existsSync(fp)) fs.unlinkSync(fp); } catch {}
        }
    }
    store.remove(job.id);
    res.json({ success: true, message: 'Job dihapus' });
});

router.delete('/jobs', requireAuth, (req, res) => {
    const statuses = ['done', 'failed', 'cancelled'];
    let count = 0;
    for (const job of store.getAll()) {
        if (statuses.includes(job.status)) {
            if (job.result && job.result.fileName) {
                const fp = path.join(cfg.OUTPUT_DIR, job.result.fileName);
                try { if (fs.existsSync(fp)) fs.unlinkSync(fp); } catch {}
            }
            if (job.result && job.result.files) {
                for (const f of job.result.files) {
                    const fp = path.join(cfg.OUTPUT_DIR, f.fileName);
                    try { if (fs.existsSync(fp)) fs.unlinkSync(fp); } catch {}
                }
            }
            store.remove(job.id);
            count++;
        }
    }
    res.json({ success: true, deleted: count });
});

module.exports = router;
