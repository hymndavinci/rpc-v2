/**
 * ss.js — screenshot command.
 * Stable render mode:
 * - page cache-bust OFF by default
 * - image cache TTL 60s handled by worker
 * - unique Discord attachment filename
 * - deleting worker job/output after upload
 *
 * #17: helper umum (isUrl, fmtDuration, download, local URL) pindah ke
 * utils/workerJobUtils.js. Yang tinggal di sini hanya perilaku khas ss:
 * parse argumen + clamp (#5), poll dengan pesan 404 + cancel saat timeout,
 * dan validasi bahwa file worker benar-benar gambar.
 */
const { isUrl, fmtDuration, clampJobOpts, downloadBuffer, localDownloadUrl } = require('../utils/workerJobUtils');

let worker;
try {
    worker = require('../utils/workerClient');
} catch (e) {
    console.error('[ss] workerClient tidak ditemukan:', e.message);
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

    // #5 sisi command: clamp delay (maks 15 dtk), viewport (320–1920 × 240–3000),
    // dan imageCacheTtl sebelum submit job — nilai mentah user tidak lagi
    // bisa menahan slot worker selama berjam-jam.
    return { url: clean[0], opts: clampJobOpts(opts) };
}

function toLocalWorkerFileUrl(fileUrl) {
    const local = localDownloadUrl(fileUrl);
    try {
        const u = new URL(local);
        if (u.pathname.startsWith('/worker-api/files/') || u.pathname.startsWith('/files/')) {
            const antiCache = `__download_bust=${Date.now()}_${Math.random().toString(36).slice(2)}`;
            const sep = u.search ? '&' : '?';
            return `${local}${sep}${antiCache}`;
        }
    } catch {}
    return local;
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
            try { await worker.cancelJob(jobId); } catch {}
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

            const buf = await downloadBuffer(toLocalWorkerFileUrl(r.fileUrl), {
                maxBytes: 24 * 1024 * 1024, // Discord upload limit safety
                headers: {
                    'Cache-Control': 'no-cache, no-store, must-revalidate',
                    'Pragma': 'no-cache',
                    'Expires': '0',
                },
            });
            const image = detectImageBuffer(buf);
            if (!image) {
                const preview = previewNonImage(buf);
                throw new Error(`Worker file bukan image valid.${preview ? ` preview=${preview}` : ''}`);
            }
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
