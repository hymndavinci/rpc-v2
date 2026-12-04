const { spawn }    = require('child_process');
const { pipeline } = require('stream/promises');
const fs           = require('fs');
const path         = require('path');
const os           = require('os');
const axios        = require('axios');
const dns          = require('dns').promises;
const crypto       = require('crypto');
const tls          = require('tls');
const QRCode       = require('qrcode');
const whoisJson    = require('whois-json');
const ffmpegStatic = require('ffmpeg-static');

const PROJECT_ROOT = path.resolve(__dirname, '..', '..', '..');

let _chromium = null;
function getChromium() {
    if (!_chromium) _chromium = require('playwright').chromium;
    return _chromium;
}

let _cheerio = null;
function getCheerio() {
    if (!_cheerio) _cheerio = require('cheerio');
    return _cheerio;
}

let _sharp = null;
function getSharp() {
    if (!_sharp) _sharp = require('sharp');
    return _sharp;
}

let _Tesseract = null;
function getTesseract() {
    if (!_Tesseract) _Tesseract = require('tesseract.js');
    return _Tesseract;
}

let _ytdlLoaded = false;
let _ytdl = null;
function getYtdl() {
    if (!_ytdlLoaded) {
        _ytdlLoaded = true;
        try { _ytdl = require('@distube/ytdl-core'); } catch { _ytdl = null; }
    }
    return _ytdl;
}

// Lazy proxies keep backward compatibility with runner modules that destructure
// ctx properties (e.g. text.js) without eagerly loading heavy modules at boot.
function makeLazyModuleProxy(loader) {
    return new Proxy({}, {
        get(_target, prop) {
            if (prop === 'then' || prop === Symbol.toStringTag) return undefined;
            const mod = loader();
            const val = mod[prop];
            return typeof val === 'function' ? val.bind(mod) : val;
        },
    });
}

function makeLazyFunctionProxy(loader) {
    return new Proxy(function lazyFn(...args) {
        return loader()(...args);
    }, {
        get(_target, prop) {
            if (prop === 'then' || prop === Symbol.toStringTag) return undefined;
            const mod = loader();
            const val = mod[prop];
            return typeof val === 'function' ? val.bind(mod) : val;
        },
    });
}

const chromium  = makeLazyModuleProxy(getChromium);
const cheerio   = makeLazyModuleProxy(getCheerio);
const sharp     = makeLazyFunctionProxy(getSharp);
const Tesseract = makeLazyModuleProxy(getTesseract);

const cfg   = require('../config');
const store = require('../jobStore');
const { isSafeHttpUrlSync, assertPublicHttpUrl, assertPublicHostname, safeDnsLookup, createPinnedLookup } = require('../urlGuard');
const { signFileUrl } = require('../fileAuth');

// URL file hasil job, bertanda tangan (#11): /worker-api/files kini butuh
// x-worker-key / signed URL / sesi dashboard — URL tanpa signature akan 401
// saat bot mengunduh hasilnya. signFileUrl idempotent, jadi pemanggil yang
// sudah menandatangani sendiri (media.js) tetap aman (double-sign hanya
// memperbarui exp/sig).
function fileUrl(fileName) {
    return signFileUrl(`${cfg.PUBLIC_URL}/files/${encodeURIComponent(fileName)}`);
}

function fileSizeMb(filePath) {
    if (!fs.existsSync(filePath)) return 0;
    return Number((fs.statSync(filePath).size / 1024 / 1024).toFixed(2));
}

function validHttpUrl(input) {
    return isSafeHttpUrlSync(input);
}

function tempFile(ext) {
    return path.join(os.tmpdir(), `bunnyjellycat_${Date.now()}_${Math.random().toString(36).slice(2)}.${ext}`);
}

function resolveFfmpegCommand() {
    const envPath = process.env.FFMPEG_PATH && String(process.env.FFMPEG_PATH).trim();
    if (envPath && fs.existsSync(envPath)) return envPath;
    if (ffmpegStatic && fs.existsSync(ffmpegStatic)) return ffmpegStatic;
    return 'ffmpeg';
}

function isYouTubeUrl(input) {
    try {
        const host = new URL(input).hostname.replace(/^www\./, '');
        return host === 'youtu.be' || host.endsWith('youtube.com') || host.endsWith('youtube-nocookie.com');
    } catch { return false; }
}

function requireYtdlFallback() {
    const yd = getYtdl();
    if (!yd) throw new Error('@distube/ytdl-core belum terinstall. Pastikan package.json v2.1.8 sudah kereplace lalu restart.');
    return yd;
}

async function streamToFile(stream, outputPath) {
    await pipeline(stream, fs.createWriteStream(outputPath));
}

function bestThumbnail(thumbnails) {
    if (!Array.isArray(thumbnails) || thumbnails.length === 0) return null;
    const sorted = [...thumbnails].sort((a,b) => ((b.width || 0) * (b.height || 0)) - ((a.width || 0) * (a.height || 0)));
    return sorted[0]?.url || null;
}

async function getYoutubeInfo(url) {
    const yd = requireYtdlFallback();
    return yd.getInfo(url, {
        requestOptions: { headers: { 'User-Agent': 'Mozilla/5.0 bunnyjellycatWorker/2.1.8' } },
    });
}

async function youtubeMetadata(url) {
    const info = await getYoutubeInfo(url);
    const vd = info.videoDetails || {};
    const formats = (info.formats || []).map(f => ({
        formatId: f.itag ? String(f.itag) : null,
        ext: f.container || null,
        quality: f.qualityLabel || f.audioQuality || null,
        filesize: f.contentLength ? Number(f.contentLength) : null,
        note: [f.hasVideo ? 'video' : null, f.hasAudio ? 'audio' : null, f.qualityLabel || null].filter(Boolean).join('+')
    })).slice(0, 20);
    return {
        id: vd.videoId,
        title: vd.title,
        uploader: vd.author?.name || vd.ownerChannelName || vd.channelId,
        duration: Number(vd.lengthSeconds || 0) || null,
        durationStr: vd.lengthSeconds ? `${Math.floor(Number(vd.lengthSeconds)/60)}:${String(Number(vd.lengthSeconds)%60).padStart(2,'0')}` : null,
        viewCount: vd.viewCount ? Number(vd.viewCount) : null,
        likeCount: vd.likes ? Number(vd.likes) : null,
        uploadDate: vd.uploadDate || null,
        thumbnail: bestThumbnail(vd.thumbnails),
        url: vd.video_url || url,
        formats,
        engine: 'ytdl-core',
    };
}

async function youtubeVideoDownload(job, url, outputPath) {
    const yd = requireYtdlFallback();
    store.addLog(job.id, 'Downloading YouTube video via @distube/ytdl-core...');
    const stream = yd(url, {
        filter: (format) => format.hasVideo && format.hasAudio && (format.container === 'mp4' || !format.container),
        quality: 'highest',
        requestOptions: { headers: { 'User-Agent': 'Mozilla/5.0 bunnyjellycatWorker/2.1.8' } },
    });
    await streamToFile(stream, outputPath);
}

async function youtubeAudioDownload(job, url, outputPath, audioFormat) {
    const yd = requireYtdlFallback();
    store.addLog(job.id, 'Downloading YouTube audio via @distube/ytdl-core...');
    const tmpAudio = tempFile('webm');
    try {
        const stream = yd(url, {
            filter: 'audioonly',
            quality: 'highestaudio',
            requestOptions: { headers: { 'User-Agent': 'Mozilla/5.0 bunnyjellycatWorker/2.1.8' } },
        });
        await streamToFile(stream, tmpAudio);
        const fmt = String(audioFormat || path.extname(outputPath).slice(1) || 'mp3').toLowerCase();
        const ffmpegArgs = ['-y', '-i', tmpAudio, '-vn'];
        if (fmt === 'wav') {
            ffmpegArgs.push('-c:a', 'pcm_s16le');
        } else if (fmt === 'flac') {
            ffmpegArgs.push('-c:a', 'flac');
        } else if (fmt === 'alac') {
            ffmpegArgs.push('-c:a', 'alac');
        } else if (fmt === 'mp3') {
            ffmpegArgs.push('-c:a', 'libmp3lame', '-b:a', '192k');
        } else if (fmt === 'm4a' || fmt === 'aac') {
            ffmpegArgs.push('-c:a', 'aac', '-b:a', '192k');
        } else if (fmt === 'opus') {
            ffmpegArgs.push('-c:a', 'libopus', '-b:a', '160k');
        } else if (fmt === 'ogg' || fmt === 'vorbis') {
            ffmpegArgs.push('-c:a', 'libvorbis', '-b:a', '192k');
        } else {
            ffmpegArgs.push('-b:a', '192k');
        }
        ffmpegArgs.push(outputPath);
        await runCommand(job.id, 'ffmpeg', ffmpegArgs, os.tmpdir());
    } finally {
        try { fs.unlinkSync(tmpAudio); } catch {}
    }
}

// ── Browser pool (#23a) ──────────────────────────────────────────────────────
// Sebelumnya tiap job screenshot/PDF me-launch browser Playwright baru
// (~100–300 MB RAM + startup 1–3 dtk). Sekarang satu browser dipakai bersama,
// tiap job membuat context-nya sendiri (ringan, terisolasi) dan menutupnya
// setelah selesai. Bila browser crash/disconnect, referensi di-reset sehingga
// acquire berikutnya me-launch ulang. Opt-out: PLAYWRIGHT_SHARED_BROWSER=0
// (kembali ke launch per job, perilaku lama).
let sharedBrowser = null;
let sharedBrowserLaunching = null;
const BROWSER_LAUNCH_ARGS = ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage', '--font-render-hinting=none'];

function isSharedBrowserEnabled() {
    const raw = String(process.env.PLAYWRIGHT_SHARED_BROWSER || '').toLowerCase();
    return raw !== '0' && raw !== 'false' && raw !== 'no' && raw !== 'off';
}

async function getSharedBrowser() {
    if (sharedBrowser && sharedBrowser.isConnected && sharedBrowser.isConnected()) return sharedBrowser;
    if (sharedBrowserLaunching) return sharedBrowserLaunching;
    sharedBrowserLaunching = (async () => {
        const browser = await getChromium().launch({ headless: true, args: BROWSER_LAUNCH_ARGS });
        browser.on('disconnected', () => {
            if (sharedBrowser === browser) sharedBrowser = null;
        });
        sharedBrowser = browser;
        return browser;
    })();
    try {
        return await sharedBrowserLaunching;
    } catch (err) {
        sharedBrowser = null;
        throw err;
    } finally {
        sharedBrowserLaunching = null;
    }
}

// Acquire browser untuk satu job. Mengembalikan { browser, owned }: bila pool
// aktif, browser milik bersama (jangan ditutup pemanggil); bila pool
// dimatikan, browser baru milik job ini (pemanggil wajib menutupnya).
async function acquireBrowser() {
    if (!isSharedBrowserEnabled()) {
        const browser = await getChromium().launch({ headless: true, args: BROWSER_LAUNCH_ARGS });
        return { browser, owned: true };
    }
    const browser = await getSharedBrowser();
    return { browser, owned: false };
}

async function closeSharedBrowser() {
    let browser = sharedBrowser;
    sharedBrowser = null;
    if (!browser && sharedBrowserLaunching) {
        try { browser = await sharedBrowserLaunching; } catch {}
        if (sharedBrowser === browser) sharedBrowser = null;
    }
    if (!browser) return;
    try {
        if (!browser.isConnected || browser.isConnected()) {
            await browser.close();
        }
    } catch {}
}

// Cap akumulasi stdout/stderr (#27): tanpa batas, output proses yang cerewet
// (ffmpeg progress) dibuffer ke RAM tanpa henti.
const RUN_COMMAND_OUTPUT_CAP = 1024 * 1024; // 1 MB per stream
function appendCapped(current, chunk, truncated) {
    if (truncated) return { text: current, truncated: true };
    const next = current + chunk;
    if (next.length > RUN_COMMAND_OUTPUT_CAP) {
        return { text: next.slice(0, RUN_COMMAND_OUTPUT_CAP) + '\n[truncated]', truncated: true };
    }
    return { text: next, truncated: false };
}

const SAFE_SUBPROCESS_ENV_KEYS = [
    'PATH',
    'HOME',
    'USERPROFILE',
    'TMPDIR',
    'TEMP',
    'TMP',
    'LANG',
    'LC_ALL',
    'SSL_CERT_FILE',
    'SYSTEMROOT',
];

function buildSubprocessEnv() {
    const env = {};
    for (const key of SAFE_SUBPROCESS_ENV_KEYS) {
        if (process.env[key] !== undefined) env[key] = process.env[key];
    }
    return env;
}

function killProcessTree(child) {
    if (typeof store.killProcessTree === 'function') {
        return store.killProcessTree(child);
    }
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

function runCommand(jobId, command, args, cwd) {
    cwd = cwd || cfg.OUTPUT_DIR;
    if (command === 'ffmpeg') command = resolveFfmpegCommand();
    const signal = typeof store.getAbortSignal === 'function' ? store.getAbortSignal(jobId) : undefined;
    if (signal && signal.aborted) {
        return Promise.reject(new Error('Job dibatalkan'));
    }
    return new Promise((resolve, reject) => {
        const child = spawn(command, args, {
            cwd,
            shell: false,
            env: buildSubprocessEnv(),
            detached: process.platform !== 'win32',
            windowsHide: true,
        });
        store.registerProcess(jobId, child);
        let stdout = '', stderr = '';
        let stdoutTruncated = false, stderrTruncated = false;
        let settled = false;

        const finish = (fn, value) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            if (signal) signal.removeEventListener('abort', onAbort);
            store.unregisterProcess(jobId);
            fn(value);
        };

        const onAbort = () => {
            killProcessTree(child);
            finish(reject, new Error('Job dibatalkan'));
        };
        if (signal) {
            signal.addEventListener('abort', onAbort, { once: true });
        }

        const timer = setTimeout(() => {
            killProcessTree(child);
            finish(reject, new Error('Job timeout'));
        }, cfg.JOB_TIMEOUT_MS);
        if (typeof timer.unref === 'function') timer.unref();

        child.stdout.on('data', d => { const t = d.toString(); ({ text: stdout, truncated: stdoutTruncated } = appendCapped(stdout, t, stdoutTruncated)); store.addLog(jobId, t); });
        child.stderr.on('data', d => { const t = d.toString(); ({ text: stderr, truncated: stderrTruncated } = appendCapped(stderr, t, stderrTruncated)); store.addLog(jobId, t); });
        child.on('error', err => finish(reject, err));
        child.on('close', code => {
            if (code !== 0) return finish(reject, new Error(stderr.trim() || `Exit code ${code}`));
            finish(resolve, { stdout, stderr });
        });
    });
}

module.exports = { PROJECT_ROOT, spawn, pipeline, fs, path, os, axios, chromium, cheerio, dns, crypto, tls, QRCode, sharp, Tesseract, getChromium, getCheerio, getSharp, getTesseract, getYtdl, whoisJson, ffmpegStatic, cfg, store, isSafeHttpUrlSync, assertPublicHttpUrl, assertPublicHostname, safeDnsLookup, createPinnedLookup, fileUrl, fileSizeMb, validHttpUrl, tempFile, resolveFfmpegCommand, isYouTubeUrl, requireYtdlFallback, streamToFile, bestThumbnail, getYoutubeInfo, youtubeMetadata, youtubeVideoDownload, youtubeAudioDownload, killProcessTree, runCommand, getSharedBrowser, acquireBrowser, closeSharedBrowser, isSharedBrowserEnabled };
