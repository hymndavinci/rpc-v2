const worker = require('../../utils/workerClient');
const { asyncRoute, sendError } = require('../utils/asyncRoute');

const JOB_ID_RE = /^[a-zA-Z0-9_-]{1,64}$/;

function isValidJobId(id) {
    return typeof id === 'string' && JOB_ID_RE.test(id);
}

function required(body, fields) {
    const missing = fields.filter((field) => body[field] === undefined || body[field] === null || body[field] === '');
    if (missing.length) {
        const err = new Error(`${missing.join(', ')} wajib diisi`);
        err.statusCode = 400;
        throw err;
    }
}

function pick(body, fields) {
    const out = {};
    for (const field of fields) {
        if (body[field] !== undefined) out[field] = body[field];
    }
    return out;
}

function sendWorkerNotConfigured(res) {
    return res.status(503).json({ success: false, error: 'WORKER_URL / WORKER_SECRET belum dikonfigurasi di .env' });
}

function sendWorkerError(res, error) {
    const upstreamCode = Number(error?.statusCode || error?.status || 0);
    // Jangan pernah meneruskan 401/403 dari worker upstream ke browser dashboard:
    // SPA menganggap HTTP 401 berarti sesi login dashboard habis ("Session expired").
    if (upstreamCode === 401 || upstreamCode === 403) {
        return res.status(502).json({
            success: false,
            error: 'Autentikasi ke worker ditolak (periksa WORKER_SECRET / SLIM_MODE di .env).',
        });
    }
    if (upstreamCode === 503) {
        return res.status(503).json({
            success: false,
            error: error?.message || 'Worker tidak tersedia saat ini.',
        });
    }
    return sendError(res, error, error?.statusCode || 502);
}

function bindPost(app, route, handler) {
    app.post(route, asyncRoute(async (req, res) => {
        if (!worker.isConfigured()) return sendWorkerNotConfigured(res);
        try {
            const data = await handler(req.body || {}, req);
            res.json(data);
        } catch (error) {
            sendWorkerError(res, error);
        }
    }));
}

module.exports = function registerWorkerProxyRoutes(app) {
    // Jalan pintas cache health (#23c): endpoint ini dipoll tiap 4 dtk dan
    // tiap poll adalah HTTP round-trip ke worker. Cache respons sukses 3 dtk
    // di sini (di atas cache 30 dtk sisi worker sendiri). Error tidak di-cache.
    const WORKER_HEALTH_CACHE_TTL_MS = 3000;
    let workerHealthCache = null;
    let workerHealthCacheAt = 0;

    app.get('/api/worker/health', asyncRoute(async (req, res) => {
        if (!worker.isConfigured()) {
            return sendWorkerNotConfigured(res);
        }
        if (workerHealthCache && Date.now() - workerHealthCacheAt < WORKER_HEALTH_CACHE_TTL_MS) {
            return res.json(workerHealthCache);
        }
        try {
            const data = await worker.getHealth();
            workerHealthCache = { success: true, ...data };
            workerHealthCacheAt = Date.now();
            res.json(workerHealthCache);
        } catch (error) {
            sendWorkerError(res, error);
        }
    }));

    app.get('/api/worker/jobs', asyncRoute(async (req, res) => {
        if (!worker.isConfigured()) return sendWorkerNotConfigured(res);
        try {
            const data = await worker.listJobs({ status: req.query.status, type: req.query.type, limit: req.query.limit });
            res.json(data);
        } catch (error) {
            sendWorkerError(res, error);
        }
    }));

    app.get('/api/worker/jobs/:id', asyncRoute(async (req, res) => {
        if (!worker.isConfigured()) return sendWorkerNotConfigured(res);
        if (!isValidJobId(req.params.id)) return res.status(400).json({ success: false, error: 'Invalid jobId' });
        try { res.json(await worker.getJob(encodeURIComponent(req.params.id))); }
        catch (error) { sendWorkerError(res, error); }
    }));

    app.post('/api/worker/jobs/:id/cancel', asyncRoute(async (req, res) => {
        if (!worker.isConfigured()) return sendWorkerNotConfigured(res);
        if (!isValidJobId(req.params.id)) return res.status(400).json({ success: false, error: 'Invalid jobId' });
        try { res.json(await worker.cancelJob(encodeURIComponent(req.params.id))); }
        catch (error) { sendWorkerError(res, error); }
    }));

    app.delete('/api/worker/jobs/:id', asyncRoute(async (req, res) => {
        if (!worker.isConfigured()) return sendWorkerNotConfigured(res);
        if (!isValidJobId(req.params.id)) return res.status(400).json({ success: false, error: 'Invalid jobId' });
        try { res.json(await worker.deleteJob(encodeURIComponent(req.params.id))); }
        catch (error) { sendWorkerError(res, error); }
    }));

    app.delete('/api/worker/jobs', asyncRoute(async (req, res) => {
        if (!worker.isConfigured()) return sendWorkerNotConfigured(res);
        try { res.json(await worker.cleanupJobs()); }
        catch (error) { sendWorkerError(res, error); }
    }));

    bindPost(app, '/api/worker/audio', (body) => {
        required(body, ['url']);
        return worker.submitAudio(body.url, pick(body, ['audioFormat', 'audioQuality', 'callbackUrl']));
    });

    bindPost(app, '/api/worker/video', (body) => {
        required(body, ['url']);
        return worker.submitVideo(body.url, pick(body, ['format', 'quality', 'callbackUrl']));
    });

    bindPost(app, '/api/worker/metadata', (body) => {
        required(body, ['url']);
        return worker.submitMetadata(body.url);
    });

    bindPost(app, '/api/worker/screenshot', (body) => {
        required(body, ['url']);
        return worker.submitScreenshot(body.url, pick(body, ['fullPage', 'width', 'height', 'waitFor']));
    });

    bindPost(app, '/api/worker/scrape', (body) => {
        required(body, ['url']);
        return worker.submitScrape(body.url, pick(body, ['selector', 'callbackUrl']));
    });

    bindPost(app, '/api/worker/convert', (body) => {
        required(body, ['inputUrl']);
        return worker.submitConvert(body.inputUrl, pick(body, ['outputFormat', 'videoBitrate', 'audioBitrate']));
    });

    bindPost(app, '/api/worker/compress', (body) => {
        required(body, ['url']);
        return worker.submitCompress(body.url, pick(body, ['crf', 'maxHeight', 'format']));
    });

    bindPost(app, '/api/worker/thumbnail', (body) => {
        required(body, ['url']);
        return worker.submitThumbnail(body.url);
    });

    bindPost(app, '/api/worker/qr', (body) => {
        required(body, ['text']);
        return worker.submitQr(body.text, pick(body, ['size']));
    });

    bindPost(app, '/api/worker/pdf', (body) => {
        required(body, ['url']);
        return worker.submitPdf(body.url, pick(body, ['format', 'landscape', 'width', 'height']));
    });

    bindPost(app, '/api/worker/imginfo', (body) => {
        required(body, ['url']);
        return worker.submitImginfo(body.url);
    });

    bindPost(app, '/api/worker/ocr', (body) => {
        required(body, ['url']);
        return worker.submitOcr(body.url, pick(body, ['lang']));
    });

    bindPost(app, '/api/worker/iplookup', (body) => {
        required(body, ['target']);
        return worker.submitIplookup(body.target);
    });

    bindPost(app, '/api/worker/whois', (body) => {
        required(body, ['domain']);
        return worker.submitWhois(body.domain);
    });

    bindPost(app, '/api/worker/dns', (body) => {
        required(body, ['domain']);
        const opts = pick(body, ['type', 'types']);
        if (opts.types === undefined && opts.type !== undefined) {
            opts.types = Array.isArray(opts.type) ? opts.type : [opts.type];
        }
        return worker.submitDns(body.domain, opts);
    });

    bindPost(app, '/api/worker/ytplaylist', (body) => {
        required(body, ['url']);
        return worker.submitYtplaylist(body.url, pick(body, ['limit', 'audioOnly', 'audioFormat', 'format']));
    });

    bindPost(app, '/api/worker/gifmaker', (body) => {
        required(body, ['url']);
        return worker.submitGifmaker(body.url, pick(body, ['startTime', 'duration', 'fps', 'width']));
    });

    bindPost(app, '/api/worker/httpcheck', (body) => {
        required(body, ['url']);
        return worker.submitHttpcheck(body.url, pick(body, ['method', 'timeoutMs']));
    });

    bindPost(app, '/api/worker/extractlinks', (body) => {
        required(body, ['url']);
        return worker.submitExtractlinks(body.url, pick(body, ['limit']));
    });

    bindPost(app, '/api/worker/hash', (body) => {
        if (!body.text && !body.url) {
            const err = new Error('text atau url wajib diisi');
            err.statusCode = 400;
            throw err;
        }
        return worker.submitHash(pick(body, ['text', 'url', 'maxMb']));
    });

    bindPost(app, '/api/worker/robots', (body) => {
        required(body, ['url']);
        return worker.submitRobots(body.url);
    });

    bindPost(app, '/api/worker/textstats', (body) => {
        if (!body.text && !body.url) {
            const err = new Error('text atau url wajib diisi');
            err.statusCode = 400;
            throw err;
        }
        return worker.submitTextstats(pick(body, ['text', 'url']));
    });

    bindPost(app, '/api/worker/uuid', (body) => worker.submitUuid(pick(body, ['count'])));

    bindPost(app, '/api/worker/base64', (body) => {
        required(body, ['text']);
        return worker.submitBase64(body.mode, body.text);
    });

    bindPost(app, '/api/worker/urlcode', (body) => {
        required(body, ['text']);
        return worker.submitUrlcode(body.mode, body.text);
    });

    bindPost(app, '/api/worker/jsonfmt', (body) => {
        required(body, ['text']);
        return worker.submitJsonfmt(body.text, pick(body, ['minify']));
    });

    bindPost(app, '/api/worker/regex', (body) => {
        required(body, ['pattern', 'text']);
        return worker.submitRegex(body.pattern, body.flags, body.text);
    });

    bindPost(app, '/api/worker/color', (body) => {
        required(body, ['color']);
        return worker.submitColor(body.color);
    });

    bindPost(app, '/api/worker/timestamp', (body) => worker.submitTimestamp(body.value));

    bindPost(app, '/api/worker/slugify', (body) => {
        required(body, ['text']);
        return worker.submitSlugify(body.text);
    });

    bindPost(app, '/api/worker/password', (body) => worker.submitPassword(pick(body, ['length', 'count'])));

    bindPost(app, '/api/worker/headers', (body) => {
        required(body, ['url']);
        return worker.submitHeaders(body.url);
    });

    bindPost(app, '/api/worker/redirects', (body) => {
        required(body, ['url']);
        return worker.submitRedirects(body.url);
    });

    bindPost(app, '/api/worker/sslcert', (body) => {
        required(body, ['domain']);
        return worker.submitSslcert(body.domain);
    });

    bindPost(app, '/api/worker/og', (body) => {
        required(body, ['url']);
        return worker.submitOg(body.url);
    });

    bindPost(app, '/api/worker/favicon', (body) => {
        required(body, ['url']);
        return worker.submitFavicon(body.url);
    });

    bindPost(app, '/api/worker/sitemap', (body) => {
        required(body, ['url']);
        return worker.submitSitemap(body.url);
    });

    bindPost(app, '/api/worker/rss', (body) => {
        required(body, ['url']);
        return worker.submitRss(body.url);
    });

    bindPost(app, '/api/worker/minify', (body) => {
        if (!body.text && !body.url) {
            const err = new Error('text atau url wajib diisi');
            err.statusCode = 400;
            throw err;
        }
        return worker.submitMinify(pick(body, ['kind', 'text', 'url']));
    });

    bindPost(app, '/api/worker/diff', (body) => worker.submitDiff(body.a, body.b));

    bindPost(app, '/api/worker/mime', (body) => {
        required(body, ['url']);
        return worker.submitMime(body.url);
    });

    bindPost(app, '/api/worker/emails', (body) => {
        if (!body.text && !body.url) {
            const err = new Error('text atau url wajib diisi');
            err.statusCode = 400;
            throw err;
        }
        return worker.submitEmails(pick(body, ['text', 'url']));
    });

    bindPost(app, '/api/worker/wordfreq', (body) => {
        if (!body.text && !body.url) {
            const err = new Error('text atau url wajib diisi');
            err.statusCode = 400;
            throw err;
        }
        return worker.submitWordfreq(pick(body, ['text', 'url', 'limit']));
    });

    bindPost(app, '/api/worker/robotscheck', (body) => {
        required(body, ['url']);
        return worker.submitRobotscheck(body.url, pick(body, ['path', 'userAgent']));
    });
};
