/**
 * Worker download commands
 * Generated from dl.js
 */

const path = require('path');
const https = require('https');
const http = require('http');
const { URL } = require('url');

// ── Worker client ─────────────────────────────────────────────────────────────
let worker;
try {
    worker = require('../utils/workerClient');
} catch (e) {
    console.error('[Worker Command] workerClient tidak ditemukan:', e.message);
}

// ── Helpers ───────────────────────────────────────────────────────────────────

function isUrl(str) {
    try { new URL(str); return true; } catch { return false; }
}

function fmtDuration(sec) {
    if (!sec) return '?';
    sec = Math.floor(sec);
    if (sec < 60) return `${sec}s`;
    const m = Math.floor(sec / 60), s = sec % 60;
    if (m < 60) return `${m}m ${s}s`;
    const h = Math.floor(m / 60);
    return `${h}h ${m % 60}m`;
}

function fmtSize(mb) {
    if (!mb) return '?';
    return mb >= 1 ? `${mb.toFixed(1)} MB` : `${Math.round(mb * 1024)} KB`;
}

function toLocalWorkerFileUrl(fileUrl) {
    try {
        const u = new URL(fileUrl);

        // Embedded worker returns public URLs like:
        // https://your-worker.example.com/worker-api/files/xxx.png
        // From inside the same container, public-IP hairpin can hang.
        // Download the file through localhost instead.
        if (u.pathname.startsWith('/worker-api/files/') || u.pathname.startsWith('/files/')) {
            const localBase = (
                process.env.LOCAL_WORKER_URL ||
                `http://127.0.0.1:${process.env.PORT || 2105}/worker-api`
            ).replace(/\/$/, '');

            const base = new URL(localBase);
            const filePath = u.pathname.startsWith('/worker-api/')
                ? u.pathname.replace(/^\/worker-api/, '')
                : u.pathname;

            return `${base.origin}${base.pathname.replace(/\/$/, '')}${filePath}${u.search}`;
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
            headers: { 'User-Agent': 'HymnPlusWorkerClient/1.1' },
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
            res.on('data', c => chunks.push(c));
            res.on('end', () => resolve(Buffer.concat(chunks)));
            res.on('error', reject);
        });

        req.setTimeout(120000, () => {
            req.destroy(new Error(`Download timeout: ${realUrl}`));
        });

        req.on('error', reject);
    });
}

async function pollAndReport(jobId, statusMsg, label) {
    const maxWait = 10 * 60 * 1000;
    const interval = 3000;
    const start = Date.now();
    let dots = 0;

    while (true) {
        await new Promise(r => setTimeout(r, interval));
        dots = (dots + 1) % 4;
        const elapsed = Math.round((Date.now() - start) / 1000);
        try { await statusMsg.edit(`\`\`\`\n⏳ ${label} — processing${'.'.repeat(dots + 1)}\n   Elapsed: ${fmtDuration(elapsed)}\n\`\`\``); } catch (_) {}

        let data;
        try { data = await worker.getJob(jobId); } catch (e) { throw new Error(`Gagal cek status: ${e.message}`); }

        const job = data.job;
        if (!job) throw new Error('Job tidak ditemukan');
        if (job.status === 'done')      return job;
        if (job.status === 'failed')    throw new Error(job.error || 'Job gagal');
        if (job.status === 'cancelled') throw new Error('Job dibatalkan');
        if (Date.now() - start > maxWait) throw new Error('Timeout');
    }
}

async function runDownload(message, url, type, opts = {}) {
    if (!worker || !worker.isConfigured())
        return message.channel.send('\`\`\`❌ Worker belum dikonfigurasi. Set WORKER_URL dan WORKER_SECRET di .env\`\`\`');

    if (!isUrl(url))
        return message.channel.send('\`\`\`❌ URL tidak valid\`\`\`');

    const statusMsg = await message.channel.send(
        `\`\`\`\n⏳ Submitting ${type}...\n   ${url.slice(0, 60)}${url.length > 60 ? '…' : ''}\n\`\`\``
    );

    try {
        let submitResult;
        if (type === 'audio')      submitResult = await worker.submitAudio(url, opts);
        else if (type === 'video') submitResult = await worker.submitVideo(url, opts);
        else if (type === 'metadata')   submitResult = await worker.submitMetadata(url);
        else if (type === 'screenshot') submitResult = await worker.submitScreenshot(url, opts);
        else if (type === 'scrape')     submitResult = await worker.submitScrape(url, opts);

        if (!submitResult.success)
            return statusMsg.edit(`\`\`\`❌ Gagal submit: ${submitResult.error || 'Unknown'}\`\`\``);

        const jobId = submitResult.jobId;
        await statusMsg.edit(`\`\`\`\n⏳ Job queued — ID: ${jobId}\n   Waiting..\n\`\`\``);

        const job = await pollAndReport(jobId, statusMsg, type.toUpperCase());
        const r = job.result || {};

        if (type === 'metadata') {
            let msg = '\`\`\`\n╭─[ VIDEO INFO ]─────────────────────╮\n\n';
            msg += `  Title    : ${(r.title || '?').slice(0, 50)}\n`;
            msg += `  Channel  : ${r.uploader || r.channel || '?'}\n`;
            msg += `  Duration : ${fmtDuration(r.duration)}\n`;
            msg += `  Views    : ${r.view_count ? r.view_count.toLocaleString() : '?'}\n`;
            if (r.formats && r.formats.length) msg += `  Formats  : ${r.formats.slice(0,4).map(f=>f.format_id||f.ext||'?').join(', ')}\n`;
            msg += '\n╰────────────────────────────────────╯\n\`\`\`';
            await statusMsg.edit(msg);
            if (r.thumbnail) { try { const buf = await downloadBuffer(r.thumbnail); await message.channel.send({ files:[{ attachment: buf, name:'thumbnail.jpg' }] }); } catch(_){} }
            try { await worker.deleteJob(jobId); } catch(_){}
            return;
        }

        if (type === 'screenshot') {
            if (!r.fileUrl) return statusMsg.edit('\`\`\`❌ Tidak ada file screenshot\`\`\`');
            await statusMsg.edit('\`\`\`✅ Done — uploading...\`\`\`');
            console.log(`[Worker Command] Uploading screenshot from ${r.fileUrl}`);
            const buf = await downloadBuffer(r.fileUrl);
            await message.channel.send({ files:[{ attachment: buf, name:'screenshot.png' }] });
            await statusMsg.delete().catch(()=>{});
            try { await worker.deleteJob(jobId); } catch(_){}
            return;
        }

        if (type === 'scrape') {
            let out = '';
            if (r.title) out += `Title: ${r.title}\n\n`;
            if (r.text) out += r.text.slice(0, 1700);
            await statusMsg.edit(`\`\`\`\n╭─[ SCRAPE ]──────────────────────────╮\n\n${out}\n\n╰─────────────────────────────────────╯\n\`\`\``);
            try { await worker.deleteJob(jobId); } catch(_){}
            return;
        }

        if (!r.fileUrl) return statusMsg.edit('\`\`\`❌ Worker tidak mengembalikan file\`\`\`');

        if ((r.sizeMb || 0) > 25) {
            await statusMsg.edit(`\`\`\`\n⚠️ File terlalu besar (${fmtSize(r.sizeMb)}) > 25MB\n   ${r.fileUrl}\n\`\`\``);
            return;
        }

        await statusMsg.edit(`\`\`\`✅ Done (${fmtSize(r.sizeMb)}) — uploading...\`\`\``);
        console.log(`[Worker Command] Uploading ${type} from ${r.fileUrl}`);
        const buf = await downloadBuffer(r.fileUrl);
        const filename = r.filename || `${type}_${Date.now()}.${type === 'audio' ? 'mp3' : 'mp4'}`;
        await message.channel.send({ files:[{ attachment: buf, name: filename }] });
        await statusMsg.delete().catch(()=>{});
        try { await worker.deleteJob(jobId); } catch(_){}

    } catch (err) {
        console.error('[Worker Command] Error:', err);
        try { await statusMsg.edit(`\`\`\`❌ Error: ${err.message}\`\`\``); } catch(_){}
    }
}

module.exports = {
    name: 'dl',
    description: 'Auto download audio/video dari URL (auto detect)',
    async execute(message, args, client) {
        const url = args[0];
        if (!url) return message.channel.send('```Usage: !dl <url>```');
        if (message.deletable) message.delete().catch(() => {});
        const isAudio = /youtu|soundcloud|spotify|music\.apple/i.test(url);
        await runDownload(message, url, isAudio ? 'audio' : 'video');
    }
};