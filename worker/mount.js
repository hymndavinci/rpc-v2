/**
 * Mount embedded Worker API into the existing SV1 dashboard Express app.
 * Routes:
 *   GET  /worker-api
 *   GET  /worker-api/health
 *   POST /worker-api/jobs/...
 *   GET  /worker-api/files/...  (terproteksi — lihat worker/src/fileAuth.js:
 *                                x-worker-key, signed URL, atau sesi dashboard;
 *                                tanpa ketiganya -> 401)
 */
const express = require('express');
const fs = require('fs');
const cfg = require('./src/config');
const store = require('./src/jobStore');
const routes = require('./src/routes');
const { limiter } = require('./src/middleware');
const { filesLimiter, requireFileAccess } = require('./src/fileAuth');

let mounted = false;
let cleanupTimer = null;
let postAuthFilesMiddleware = null;

function mountEmbeddedWorker(app) {
    if (mounted) {
        return {
            mountPostAuthFiles(targetApp) {
                if (postAuthFilesMiddleware && targetApp) {
                    targetApp.use('/worker-api/files', ...postAuthFilesMiddleware);
                }
            },
        };
    }
    mounted = true;

    fs.mkdirSync(cfg.OUTPUT_DIR, { recursive: true });

    const serveFiles = express.static(cfg.OUTPUT_DIR, {
        etag: false,
        lastModified: false,
        maxAge: 0,
        setHeaders(res) {
            res.setHeader('X-Content-Type-Options', 'nosniff');
            res.setHeader('Content-Security-Policy', "default-src 'none'; sandbox");
            res.setHeader('Content-Disposition', 'attachment');
        },
    });
    const noCacheHeaders = (req, res, next) => {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        res.setHeader('Pragma', 'no-cache');
        res.setHeader('Expires', '0');
        res.setHeader('Surrogate-Control', 'no-store');
        next();
    };
    const fileNotFound = (req, res) => {
        if (!res.headersSent) res.status(404).json({ success: false, error: 'File not found' });
    };
    postAuthFilesMiddleware = [noCacheHeaders, serveFiles, fileNotFound];

    // Route files TERPROTEKSI (item #11; dulu express.static publik tanpa auth
    // dan tanpa rate limit). Rantai pra-guard: rate limit -> auth key/signature.
    // Request ber-cookie sesi diteruskan ke guard dashboard (next()).
    app.use('/worker-api/files', filesLimiter, noCacheHeaders, requireFileAccess(serveFiles));

    // Skip job API limiter for /files paths so authenticated file downloads
    // aren't double rate-limited by both filesLimiter and job API limiter.
    const jobApiLimiter = (req, res, next) => {
        if (req.path === '/files' || req.path.startsWith('/files/')) return next();
        return limiter(req, res, next);
    };
    app.use('/worker-api', jobApiLimiter, routes);

    function cleanupOldOutputFiles(maxAgeMs) {
        const now = Date.now();
        let deleted = 0;
        let freedBytes = 0;
        let entries = [];
        try { entries = fs.readdirSync(cfg.OUTPUT_DIR, { withFileTypes: true }); } catch { return { deleted, freedBytes }; }
        for (const entry of entries) {
            if (!entry.isFile()) continue;
            const filePath = require('path').join(cfg.OUTPUT_DIR, entry.name);
            try {
                const st = fs.statSync(filePath);
                if (now - st.mtimeMs <= maxAgeMs) continue;
                freedBytes += st.size;
                fs.unlinkSync(filePath);
                deleted++;
            } catch {}
        }
        return { deleted, freedBytes };
    }

    cleanupTimer = setInterval(() => {
        const deletedJobs = store.cleanup(cfg.CLEANUP_AFTER_MS);
        const files = cleanupOldOutputFiles(cfg.CLEANUP_AFTER_MS);
        if (deletedJobs > 0) console.log(`[embedded-worker] Removed ${deletedJobs} old job(s)`);
        if (files.deleted > 0) console.log(`[embedded-worker] Removed ${files.deleted} old output file(s), freed ${(files.freedBytes / 1024 / 1024).toFixed(1)}MB`);
    }, 30 * 60 * 1000);

    if (cleanupTimer.unref) cleanupTimer.unref();

    console.log(`[embedded-worker] mounted at /worker-api`);
    console.log(`[embedded-worker] public url: ${cfg.PUBLIC_URL}`);
    console.log(`[embedded-worker] output dir: ${cfg.OUTPUT_DIR}`);

    return {
        mountPostAuthFiles(targetApp = app) {
            if (postAuthFilesMiddleware && targetApp) {
                targetApp.use('/worker-api/files', ...postAuthFilesMiddleware);
            }
        },
    };
}

module.exports = mountEmbeddedWorker;
