/**
 * ss.js — screenshot command.
 * Stable render mode:
 * - page cache-bust OFF by default
 * - image cache TTL 60s handled by worker
 * - unique Discord attachment filename
 * - deleting worker job/output after upload
 */
const http = require('http');
const https = require('https');
const { URL } = require('url');

let worker;
try {
    worker = require('../utils/workerClient');
} catch (e) {
    console.error('[ss] workerClient tidak ditemukan:', e.message);
}

function isUrl(str) {
    try {
        const u = new URL(str);
        return u.protocol === 'http:' || u.protocol === 'https:';
    } catch {
        return false;
    }
}


function detectImageBuffer(buf) {
    if (!Buffer.isBuffer(buf) || buf.length < 32) return null;
    if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47 && buf[4] === 0x0d && buf[5] === 0x0a && buf[6] === 0x1a && buf[7] === 0x0a) {
        return { ext: 'png', mime: 'image/png' };
    }
    if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
        return { ext: 'jpg', mime: 'image/jpeg' };
    }
    if (buf.slice(0, 4).toString('ascii') === 'RIFF' && buf.slice(8, 12).toString('ascii') === 'WEBP') {
        return { ext: 'webp', mime: 'image/webp' };
    }
    return null;
}

function previewNonImage(buf) {
    return String(buf.slice(0, 180).toString('utf8') || '')
        .replace(/[\r\n\t]+/g, ' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 160);
}

function fmtDuration(sec) {
    sec = Math.max(0, Math.floor(Number(sec) || 0));
    if (sec < 60) return `${sec}s`;
    return `${Math.floor(sec / 60)}m ${sec % 60}s`;
}

function parseArgs(args) {
    const opts = {
        fullPage: true,
        width: 1366,
        height: 768,
        waitFor: 'load',
        delay: Number(process.env.SS_RENDER_DELAY || 5000),
        cacheBust: process.env.SS_PAGE_CACHE_BUST === 'true',
        noCache: process.env.SS_HARD_NOCACHE === 'true',
        imageCacheTtl: Number(process.env.SS_IMAGE_CACHE_TTL_MS || 60000),
        scroll: true,
    };

    const clean = [];
    for (let i = 0; i < args.length; i++) {
        const a = args[i];
        if (a === '--delay' && args[i + 1]) opts.delay = Number(args[++i]) || opts.delay;
        else if (a.startsWith('--delay=')) opts.delay = Number(a.split('=').slice(1).join('=')) || opts.delay;
        else if (a === '--wait' && args[i + 1]) opts.waitForSelector = args[++i];
        else if (a.startsWith('--wait=')) opts.waitForSelector = a.split('=').slice(1).join('=');
        else if (a === '--viewport' && args[i + 1]) {
            const [w, h] = String(args[++i]).toLowerCase().split('x').map(n => Number(n));
            if (w && h) { opts.width = w; opts.height = h; }
        }
        else if (a.startsWith('--viewport=')) {
            const [w, h] = a.split('=').slice(1).join('=').toLowerCase().split('x').map(n => Number(n));
            if (w && h) { opts.width = w; opts.height = h; }
        }
        else if (a === '--mobile') { opts.width = 390; opts.height = 844; }
        else if (a === '--no-full') opts.fullPage = false;
        else if (a === '--no-scroll') opts.scroll = false;
        else if (a === '--fresh' || a === '--no-cache') { opts.cacheBust = true; opts.noCache = true; opts.imageCacheTtl = 0; }
        else if (a === '--cache') { opts.cacheBust = false; opts.noCache = false; opts.imageCacheTtl = Number(process.env.SS_IMAGE_CACHE_TTL_MS || 60000); }
        else if (a === '--cache-ttl' && args[i + 1]) opts.imageCacheTtl = Math.max(0, Number(args[++i]) || 0) * 1000;
        else if (a.startsWith('--cache-ttl=')) opts.imageCacheTtl = Math.max(0, Number(a.split('=').slice(1).join('=')) || 0) * 1000;
        else clean.push(a);
    }

    return { url: clean[0], opts };
}

function toLocalWorkerFileUrl(fileUrl) {
    try {
        const u = new URL(fileUrl);
        if (u.pathname.startsWith('/worker-api/files/') || u.pathname.startsWith('/files/')) {
            // Derive local base from LOCAL_WORKER_URL env var (same one workerClient uses),
            // falling back to WORKER_PORT if set, then the dashboard PORT.
            // This avoids mismatches when the dashboard and worker run on different ports.
            const localBase = (
                process.env.LOCAL_WORKER_URL ||
                `http://127.0.0.1:${process.env.WORKER_PORT || process.env.PORT || 2105}/worker-api`
            ).replace(/\/$/, '');

            const base = new URL(localBase);
            const filePath = u.pathname.startsWith('/worker-api/')
                ? u.pathname.replace(/^\/worker-api/, '')
                : u.pathname;

            const antiCache = `__download_bust=${Date.now()}_${Math.random().toString(36).slice(2)}`;
            const sep = u.search ? '&' : '?';
            return `${base.origin}${base.pathname.replace(/\/$/, '')}${filePath}${u.search}${sep}${antiCache}`;
        }
    } catch (_) {}
    return fileUrl;
}

function downloadBuffer(fileUrl, redirects = 0) {
    return new Promise((resolve, reject) => {
        if (redirects > 5) return reject(new Error('Too many redirects'));

        const realUrl = toLocalWorkerFileUrl(fileUrl);
        let parsed;
        try { parsed = new URL(realUrl); }
        catch { return reject(new Error('Invalid file URL')); }

        const lib = parsed.protocol === 'https:' ? https : http;
        const req = lib.get(realUrl, {
            headers: {
                'User-Agent': 'HymnPlusSS/2.0',
                'Cache-Control': 'no-cache, no-store, must-revalidate',
                'Pragma': 'no-cache',
                'Expires': '0',
            },
            timeout: 120000,
        }, (res) => {
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                const next = new URL(res.headers.location, realUrl).toString();
                res.resume();
                return downloadBuffer(next, redirects + 1).then(resolve).catch(reject);
            }
            if (res.statusCode !== 200) {
                res.resume();
                return reject(new Error(`Download HTTP ${res.statusCode}`));
            }
            const chunks = [];
            let total = 0;
            let tooLarge = false;
            res.on('data', c => {
                total += c.length;
                // Discord upload limit safety + avoid buffering broken giant responses.
                if (total > 24 * 1024 * 1024) {
                    tooLarge = true;
                    req.destroy(new Error('Screenshot terlalu besar untuk diupload'));
                    return;
                }
                chunks.push(c);
            });
            res.on('end', () => {
                // Guard: 'end' can still fire after req.destroy() on some Node versions
                if (tooLarge) return reject(new Error('Screenshot terlalu besar untuk diupload'));
                const buf = Buffer.concat(chunks);
                const image = detectImageBuffer(buf);
                if (!image) {
                    const ct = String(res.headers['content-type'] || 'unknown');
                    const preview = previewNonImage(buf);
                    return reject(new Error(`Worker file bukan image valid. content-type=${ct}${preview ? ` preview=${preview}` : ''}`));
                }
                resolve({ buf, image });
            });
            res.on('error', reject);
        });

        req.setTimeout(120000, () => req.destroy(new Error(`Download timeout: ${realUrl}`)));
        req.on('error', reject);
    });
}

async function poll(jobId, statusMsg) {
    const maxWait = 10 * 60 * 1000;
    const interval = 2500;
    const start = Date.now();
    let dots = 0;

    while (true) {
        await new Promise(r => setTimeout(r, interval));
        dots = (dots + 1) % 4;
        const elapsed = Math.round((Date.now() - start) / 1000);
        await statusMsg.edit(`\`\`\`\n⏳ Screenshot rendering${'.'.repeat(dots + 1)}\nElapsed: ${fmtDuration(elapsed)}\n\`\`\``).catch(() => {});

        let data;
        try {
            data = await worker.getJob(jobId);
        } catch (err) {
            if (err && err.status === 404) {
                throw new Error(`Job screenshot hilang dari worker (404). Biasanya worker restart / jobStore in-memory ke-reset. Patch worker/src/routes.js + worker/src/jobStore.js wajib ikut dipasang.`);
            }
            throw err;
        }

        const job = data.job;
        if (!job) throw new Error('Job tidak ditemukan');
        if (job.status === 'done') return job;
        if (job.status === 'failed') {
            const logs = Array.isArray(job.logs) ? job.logs.slice(-6).join(' | ') : '';
            const reason = job.error || 'Job gagal';
            throw new Error(logs ? `${reason} | logs: ${logs}` : reason);
        }
        if (job.status === 'cancelled') throw new Error('Job dibatalkan');
        if (Date.now() - start > maxWait) {
            // Cancel the worker job so it doesn't keep running and leaking resources
            try { await worker.cancelJob(jobId); } catch (_) {}
            throw new Error('Timeout screenshot');
        }
    }
}

module.exports = {
    name: 'ss',
    aliases: ['screenshot', 'webshot', 'capture'],
    description: 'Screenshot halaman web stable + image cache TTL 60s',
    usage: 'ss <url> [--delay 10000] [--cache-ttl 60] [--fresh] [--wait .selector] [--viewport 1440x900] [--mobile] [--no-full]',

    async execute(message, args) {
        if (!worker || !worker.isConfigured()) {
            return message.channel.send('```❌ Worker belum aktif. Cek LOCAL_WORKER_URL dan WORKER_SECRET.```');
        }

        let { url, opts } = parseArgs(args);
        if (url && !url.startsWith('http://') && !url.startsWith('https://')) {
            url = 'https://' + url;
        }
        if (!url || !isUrl(url)) {
            return message.channel.send('```Usage: ss <url> [--delay 5000] [--wait .selector] [--viewport 1440x900]```');
        }

        if (message.deletable) message.delete().catch(() => {});

        const statusMsg = await message.channel.send(`\`\`\`\n⏳ Screenshot queued\nURL: ${url.slice(0, 90)}${url.length > 90 ? '…' : ''}\nCache: image TTL ${Math.round((opts.imageCacheTtl || 0) / 1000)}s\nDelay: ${opts.delay}ms\n\`\`\``);
        let statusMsgDeleted = false;

        let jobId = null;
        try {
            const submit = await worker.submitScreenshot(url, opts);
            if (!submit.success) throw new Error(submit.error || 'Gagal submit screenshot');
            jobId = submit.jobId;

            const job = await poll(jobId, statusMsg);
            const r = job.result || {};
            if (!r.fileUrl) throw new Error('Worker tidak mengembalikan file screenshot');

            await statusMsg.edit('```✅ Render selesai — uploading image...```').catch(() => {});
            console.log(`[ss] uploading screenshot job=${jobId} url=${r.fileUrl}`);

            const downloaded = await downloadBuffer(r.fileUrl);
            const buf = downloaded.buf || downloaded;
            const image = downloaded.image || detectImageBuffer(buf) || { ext: 'png' };
            const filename = `screenshot-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${image.ext}`;
            await message.channel.send({ files: [{ attachment: buf, name: filename }] });
            await statusMsg.delete().catch(() => {});
            statusMsgDeleted = true;
        } catch (err) {
            console.error('[ss] Error:', err);
            if (!statusMsgDeleted) {
                await statusMsg.edit(`\`\`\`❌ Screenshot error: ${err.message}\`\`\``).catch(() => {});
            }
        } finally {
            if (jobId) {
                try { await worker.deleteJob(jobId); } catch (e) { console.warn('[ss] cleanup failed:', e.message); }
            }
        }
    },
};