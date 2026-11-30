'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn, spawnSync } = require('child_process');
const { getStore } = require('../utils/jsonStore');
const { assertPublicHttpUrl } = require('../worker/src/urlGuard');
const voiceOwnership = require('../utils/voiceOwnership');

let ytdlCoreLoaded = false;
let ytdlCore = null;
function getYtdlCore() {
    if (!ytdlCoreLoaded) {
        ytdlCoreLoaded = true;
        try {
            ytdlCore = require('@distube/ytdl-core');
        } catch {
            ytdlCore = null;
        }
    }
    return ytdlCore;
}

let ffmpegStaticPath = null;
try {
    ffmpegStaticPath = require('ffmpeg-static');
} catch {
    ffmpegStaticPath = null;
}

const PROJECT_ROOT = path.join(__dirname, '..');
const DATA_PATH = path.join(PROJECT_ROOT, 'data', 'stream-badge.json');
const MAX_LOG_LINES = 300;
const STATS_FLUSH_INTERVAL_MS = 60_000;
const CONNECT_TIMEOUT_MS = 25_000;
const STREAM_HEALTH_POLL_MS = 10_000;
const STREAM_HANDSHAKE_POLL_MS = 1_000;
const STREAM_HANDSHAKE_TIMEOUT_MS = 35_000;
const STREAM_HEALTH_GRACE_MS = 20_000;
const STABLE_RECONNECT_RESET_MS = 60_000;
const MAX_YTDLP_JSON_STDOUT_BYTES = 2 * 1024 * 1024;
const STREAM_CACHE_TEMP_GRACE_MS = 5 * 60 * 1000;

const PRESETS = {
    'ultra-light': {
        id: 'ultra-light',
        label: 'Ultra-Light (320×180 · 2 FPS · ~40 kbps)',
        width: 320,
        height: 180,
        fps: 2,
        bitrate: 40,
        bitrateMax: 60,
    },
    low: {
        id: 'low',
        label: 'Low (480×270 · 5 FPS · ~100 kbps)',
        width: 480,
        height: 270,
        fps: 5,
        bitrate: 100,
        bitrateMax: 150,
    },
    standard: {
        id: 'standard',
        label: 'Standard (640×360 · 15 FPS · ~350 kbps)',
        width: 640,
        height: 360,
        fps: 15,
        bitrate: 350,
        bitrateMax: 500,
    },
};

const DEFAULT_ACCOUNT_CONFIG = {
    guildId: '',
    channelId: '',
    preset: 'ultra-light',
    streamType: 'go-live',
    color: '0x11111b',
    customInput: '',
    autoReconnect: true,
    autoStart: false,
    totalStreamMs: 0,
    lastStartedAt: null,
};

const store = getStore(DATA_PATH, {
    defaultValue: () => ({ accounts: {} }),
    normalize(raw) {
        if (!raw || typeof raw !== 'object') return { accounts: {} };
        const accounts = raw.accounts && typeof raw.accounts === 'object' ? raw.accounts : {};
        return { accounts };
    },
});

function runNodeScript(scriptPath, args, cwd, timeoutMs = 120_000) {
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [scriptPath, ...args], {
            cwd,
            stdio: ['ignore', 'pipe', 'pipe'],
            shell: false,
            windowsHide: true,
            env: process.env,
        });
        let output = '';
        child.stdout.on('data', (d) => { output = (output + d.toString('utf8')).slice(-1000); });
        child.stderr.on('data', (d) => { output = (output + d.toString('utf8')).slice(-1000); });
        const timer = setTimeout(() => {
            try { child.kill('SIGKILL'); } catch {}
            reject(new Error(`Timeout setelah ${Math.round(timeoutMs / 1000)} dtk`));
        }, timeoutMs);
        timer.unref();
        child.on('error', (err) => {
            clearTimeout(timer);
            reject(err);
        });
        child.on('close', (code) => {
            clearTimeout(timer);
            if (code === 0) resolve(output.trim());
            else reject(new Error(output.trim() || `Exit code ${code}`));
        });
    });
}

function findPrebuildInstallBin(pkgDir) {
    const candidates = [
        path.join(pkgDir, 'node_modules', 'prebuild-install', 'bin.js'),
        path.join(PROJECT_ROOT, 'node_modules', 'prebuild-install', 'bin.js'),
    ];
    for (const c of candidates) {
        if (fs.existsSync(c)) return c;
    }
    return null;
}

let nativeDepsRepairPromise = null;
async function ensureNativeStreamingDeps(logFn = () => {}) {
    if (nativeDepsRepairPromise) return nativeDepsRepairPromise;

    nativeDepsRepairPromise = (async () => {
        const nodeModulesDir = path.join(PROJECT_ROOT, 'node_modules');

        // 1. Ensure @lng2004/node-datachannel prebuilt binary exists (bypasses npm ignore-scripts / allowScripts)
        const dcDir = path.join(nodeModulesDir, '@lng2004', 'node-datachannel');
        const dcBin = path.join(dcDir, 'build', 'Release', 'node_datachannel.node');
        if (fs.existsSync(dcDir) && !fs.existsSync(dcBin)) {
            const prebuildBin = findPrebuildInstallBin(dcDir);
            if (prebuildBin) {
                logFn('Binary native node_datachannel belum ada — mengunduh prebuild otomatis...');
                await runNodeScript(prebuildBin, ['-r', 'napi', '--force'], dcDir, 120_000);
                if (!fs.existsSync(dcBin)) {
                    throw new Error('prebuild-install selesai tetapi build/Release/node_datachannel.node tetap tidak ditemukan.');
                }
                logFn('Prebuild native node_datachannel berhasil dipasang.');
            }
        }

        // 2. Ensure ffmpeg-static binary exists if package is installed
        const ffDir = path.join(nodeModulesDir, 'ffmpeg-static');
        const ffInstallScript = path.join(ffDir, 'install.js');
        if (ffmpegStaticPath && !fs.existsSync(ffmpegStaticPath) && fs.existsSync(ffInstallScript)) {
            logFn('Binary ffmpeg-static belum ada — mengunduh otomatis...');
            try {
                await runNodeScript(ffInstallScript, [], ffDir, 120_000);
                cachedFfmpegInfo = null;
                if (fs.existsSync(ffmpegStaticPath)) {
                    logFn('Binary ffmpeg-static berhasil dipasang.');
                }
            } catch (err) {
                logFn(`Peringatan: gagal mengunduh ffmpeg-static (${err.message}), akan memakai ffmpeg sistem bila ada.`);
            }
        }
    })().finally(() => {
        nativeDepsRepairPromise = null;
    });

    return nativeDepsRepairPromise;
}

let videoStreamLibPromise = null;
async function loadVideoStreamLib(logFn = () => {}) {
    if (!videoStreamLibPromise) {
        videoStreamLibPromise = (async () => {
            try {
                await ensureNativeStreamingDeps(logFn);
            } catch (prepErr) {
                logFn(`Auto-install prebuild gagal: ${prepErr.message}`);
            }
            return import('@dank074/discord-video-stream');
        })().catch((err) => {
            videoStreamLibPromise = null;
            const wrapped = new Error(
                `Gagal memuat @dank074/discord-video-stream (${err.message}). ` +
                'Jalankan `npm rebuild @lng2004/node-datachannel node-av ffmpeg-static` agar binary native terpasang.'
            );
            wrapped.fatal = true;
            throw wrapped;
        });
    }
    return videoStreamLibPromise;
}

let cachedFfmpegInfo = null;
function resolveFfmpeg() {
    // Once confirmed available, cache indefinitely to avoid blocking event loop on dashboard polls.
    if (cachedFfmpegInfo && (cachedFfmpegInfo.available || cachedFfmpegInfo.checkedAt > Date.now() - 60_000)) {
        return cachedFfmpegInfo;
    }

    const candidates = [];
    if (process.env.FFMPEG_PATH) candidates.push(process.env.FFMPEG_PATH);
    if (ffmpegStaticPath && fs.existsSync(ffmpegStaticPath)) candidates.push(ffmpegStaticPath);
    candidates.push('ffmpeg');

    for (const candidate of candidates) {
        try {
            const res = spawnSync(candidate, ['-version'], {
                encoding: 'utf8',
                timeout: 4000,
                windowsHide: true,
            });
            if (res.status === 0) {
                cachedFfmpegInfo = {
                    available: true,
                    path: candidate,
                    checkedAt: Date.now(),
                };
                return cachedFfmpegInfo;
            }
        } catch {
            // try next candidate
        }
    }

    cachedFfmpegInfo = {
        available: false,
        path: null,
        checkedAt: Date.now(),
    };
    return cachedFfmpegInfo;
}

function sanitizeColor(raw) {
    const str = String(raw || '').trim();
    const match = str.match(/^(?:0x|#)?([0-9a-fA-F]{6})$/);
    if (!match) return DEFAULT_ACCOUNT_CONFIG.color;
    return `0x${match[1].toLowerCase()}`;
}

function sanitizeSnowflake(raw) {
    const str = String(raw || '').trim();
    return /^\d{15,22}$/.test(str) ? str : '';
}

function sanitizePreset(raw) {
    const key = String(raw || '').trim().toLowerCase();
    return Object.prototype.hasOwnProperty.call(PRESETS, key) ? key : DEFAULT_ACCOUNT_CONFIG.preset;
}

function sanitizeStreamType(raw) {
    return raw === 'camera' ? 'camera' : 'go-live';
}

function sanitizeCustomInput(raw) {
    const str = String(raw || '').trim();
    if (!str) return '';
    if (str.length > 1000) return str.slice(0, 1000);
    if (/[\0\r\n]/.test(str)) return '';
    return str;
}

function normalizeAccountConfig(raw = {}) {
    return {
        guildId: sanitizeSnowflake(raw.guildId),
        channelId: sanitizeSnowflake(raw.channelId),
        preset: sanitizePreset(raw.preset),
        streamType: sanitizeStreamType(raw.streamType),
        color: sanitizeColor(raw.color),
        customInput: sanitizeCustomInput(raw.customInput),
        autoReconnect: raw.autoReconnect !== undefined ? Boolean(raw.autoReconnect) : true,
        autoStart: raw.autoStart !== undefined ? Boolean(raw.autoStart) : false,
        totalStreamMs: Number.isFinite(Number(raw.totalStreamMs)) && Number(raw.totalStreamMs) >= 0
            ? Math.floor(Number(raw.totalStreamMs))
            : 0,
        lastStartedAt: typeof raw.lastStartedAt === 'number' && Number.isFinite(raw.lastStartedAt)
            ? raw.lastStartedAt
            : null,
    };
}

function accountKey(accountIndex) {
    const n = Number(accountIndex);
    return String(Number.isInteger(n) && n > 0 ? n : 1);
}

function withTimeout(promise, ms, label) {
    let timer = null;
    const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error(`${label} timeout setelah ${Math.round(ms / 1000)} dtk`)), ms);
    });
    return Promise.race([promise, timeout]).finally(() => {
        if (timer) clearTimeout(timer);
    });
}

function resolveCustomInput(input) {
    if (!input) return '';
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(input)) return input;
    if (path.isAbsolute(input)) return input;
    const candidate = path.join(PROJECT_ROOT, input);
    return fs.existsSync(candidate) ? candidate : input;
}

function isLiveStreamUrl(input) {
    return /^(rtmp|rtmps|rtsp|srt):\/\//i.test(input)
        || /\.m3u8(\?|$)/i.test(input)
        || /\/manifest\/hls_variant\//i.test(input);
}

function isStaticImageInput(input) {
    const clean = input.split('?')[0].split('#')[0];
    return /\.(png|jpe?g|webp|bmp)$/i.test(clean);
}

function isHttpUrl(input) {
    return /^https?:\/\//i.test(String(input || '').trim());
}

function isDirectMediaUrl(input) {
    const clean = String(input || '').split('?')[0].split('#')[0];
    return /\.(mp4|mkv|webm|mov|avi|flv|m4v|ts|m3u8|mpd|png|jpe?g|webp|bmp|gif)$/i.test(clean);
}

function isYouTubeUrl(input) {
    try {
        const u = new URL(String(input || '').trim());
        const host = u.hostname.toLowerCase().replace(/^www\./, '');
        return host === 'youtu.be'
            || host === 'youtube.com'
            || host.endsWith('.youtube.com')
            || host === 'youtube-nocookie.com'
            || host.endsWith('.youtube-nocookie.com');
    } catch {
        return false;
    }
}

const YTDLP_PLATFORM_HOSTS = [
    'twitch.tv',
    'tiktok.com',
    'kick.com',
    'vimeo.com',
    'dailymotion.com',
    'facebook.com',
    'fb.watch',
    'instagram.com',
    'x.com',
    'twitter.com',
    'bilibili.com',
];

function needsExternalUrlResolve(input) {
    const raw = String(input || '').trim();
    if (!isHttpUrl(raw)) return false;
    if (isDirectMediaUrl(raw)) return false;
    if (isYouTubeUrl(raw)) return true;
    try {
        const host = new URL(raw).hostname.toLowerCase().replace(/^www\./, '');
        return YTDLP_PLATFORM_HOSTS.some((domain) => host === domain || host.endsWith(`.${domain}`));
    } catch {
        return false;
    }
}

function resolveYtDlpCandidates() {
    const list = [];
    if (process.env.YTDLP_PATH && fs.existsSync(process.env.YTDLP_PATH)) {
        list.push(process.env.YTDLP_PATH);
    }
    if (process.platform === 'win32') {
        const winLocal = path.join(PROJECT_ROOT, 'bin', 'yt-dlp.exe');
        if (fs.existsSync(winLocal)) list.push(winLocal);
    } else {
        const unixLocal = path.join(PROJECT_ROOT, 'bin', 'yt-dlp');
        if (fs.existsSync(unixLocal)) list.push(unixLocal);
    }
    list.push('yt-dlp');
    return list;
}

const STREAM_CACHE_DIR = path.join(PROJECT_ROOT, 'tmp', 'stream-cache');
const STREAM_CACHE_MAX_FILES = 3;
const STREAM_CACHE_MAX_MB = 80;
const inFlightDownloads = new Map();

function createAbortError(message = 'Stream dibatalkan') {
    const err = new Error(message);
    err.aborted = true;
    err.code = 'ABORT_ERR';
    return err;
}

function killChildProcess(proc, { forceImmediate = false } = {}) {
    if (!proc) return;
    try {
        if (proc.exitCode !== null || proc.signalCode !== null) return;
        proc.kill('SIGTERM');
    } catch {}
    const delay = forceImmediate ? 200 : 1500;
    const timer = setTimeout(() => {
        try {
            if (proc.exitCode === null && proc.signalCode === null) {
                proc.kill('SIGKILL');
            }
        } catch {}
    }, delay);
    if (typeof timer.unref === 'function') timer.unref();
}

function getActiveCacheFiles() {
    const active = new Set();
    if (typeof manager !== 'undefined' && manager && manager.sessions) {
        for (const s of manager.sessions.values()) {
            if (s.activeCacheFile) {
                active.add(path.resolve(s.activeCacheFile));
            }
        }
    }
    return active;
}

function isTempCacheFileName(name) {
    return name.endsWith('.part')
        || name.endsWith('.tmp')
        || /^[a-f0-9]{16}\.\d+\.\d+\.[a-z0-9]{4}\./i.test(name);
}

function pruneStreamCache(keepFile = '') {
    try {
        if (!fs.existsSync(STREAM_CACHE_DIR)) return;
        const now = Date.now();
        const keepResolved = keepFile ? path.resolve(keepFile) : '';
        const activeFiles = getActiveCacheFiles();

        const entries = fs.readdirSync(STREAM_CACHE_DIR)
            .map((name) => {
                const full = path.join(STREAM_CACHE_DIR, name);
                try {
                    const st = fs.statSync(full);
                    return st.isFile() ? { full, resolved: path.resolve(full), name, mtimeMs: st.mtimeMs } : null;
                } catch {
                    return null;
                }
            })
            .filter(Boolean)
            .sort((a, b) => b.mtimeMs - a.mtimeMs);

        let finalizedCount = 0;
        for (const e of entries) {
            if (e.resolved === keepResolved || activeFiles.has(e.resolved)) {
                if (!isTempCacheFileName(e.name)) finalizedCount += 1;
                continue;
            }
            if (isTempCacheFileName(e.name)) {
                if (now - e.mtimeMs >= STREAM_CACHE_TEMP_GRACE_MS) {
                    try { fs.unlinkSync(e.full); } catch {}
                }
                continue;
            }
            if (finalizedCount >= STREAM_CACHE_MAX_FILES) {
                try { fs.unlinkSync(e.full); } catch {}
            } else {
                finalizedCount += 1;
            }
        }
    } catch {}
}

function cleanupTempPrefixFiles(dir, tempBaseName) {
    try {
        if (!fs.existsSync(dir)) return;
        const prefix = `${tempBaseName}.`;
        for (const name of fs.readdirSync(dir)) {
            if (name.startsWith(prefix)) {
                try { fs.unlinkSync(path.join(dir, name)); } catch {}
            }
        }
    } catch {}
}

function resolveYtCookiesPath() {
    const candidates = [
        process.env.YT_COOKIES_PATH,
        path.join(PROJECT_ROOT, 'data', 'yt-cookies.txt'),
    ].filter(Boolean);
    for (const c of candidates) {
        try {
            const st = fs.statSync(c);
            if (!st.isFile() || st.size <= 0) continue;
            fs.accessSync(c, fs.constants.R_OK);
            return c;
        } catch {}
    }
    return null;
}

function buildYtDlpBaseArgs() {
    const cookiesPath = resolveYtCookiesPath();
    const ffmpeg = resolveFfmpeg();
    return [
        '--no-playlist',
        '--playlist-items', '1',
        '--no-warnings',
        '--no-check-certificates',
        '--js-runtimes', `node:${process.execPath}`,
        '--remote-components', 'ejs:github',
        ...(ffmpeg.available && ffmpeg.path ? ['--ffmpeg-location', ffmpeg.path] : []),
        ...(cookiesPath ? ['--cookies', cookiesPath] : []),
    ];
}

function runYtDlpJson(bin, url, maxHeight, timeoutMs = 35_000, options = {}) {
    const { signal, onSpawn } = options || {};
    if (signal?.aborted) {
        return Promise.reject(createAbortError());
    }
    return new Promise((resolve, reject) => {
        const h = Math.max(360, Number(maxHeight) || 360);
        const formatExpr = `bestvideo[height<=${h}][ext=mp4][protocol^=http]/best[height<=${h}][ext=mp4][protocol^=http]/bestvideo[height<=${h}][ext=mp4]/best[height<=${h}][ext=mp4]/bestvideo[height<=${h}]/best[height<=${h}]/best`;
        const args = [
            ...buildYtDlpBaseArgs(),
            '-f', formatExpr,
            '-j',
            url,
        ];
        const child = spawn(bin, args, {
            cwd: PROJECT_ROOT,
            stdio: ['ignore', 'pipe', 'pipe'],
            shell: false,
            windowsHide: true,
        });
        if (typeof onSpawn === 'function') {
            try { onSpawn(child); } catch {}
        }

        let settled = false;
        let stdout = '';
        let stdoutBytes = 0;
        let stderr = '';

        const cleanup = () => {
            clearTimeout(timer);
            if (signal) signal.removeEventListener('abort', onAbort);
        };
        const finishResolve = (val) => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve(val);
        };
        const finishReject = (err) => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(err);
        };
        const onAbort = () => {
            killChildProcess(child);
            finishReject(createAbortError());
        };
        if (signal) {
            if (signal.aborted) {
                onAbort();
                return;
            }
            signal.addEventListener('abort', onAbort, { once: true });
        }

        child.stdout.on('data', (d) => {
            if (settled) return;
            stdoutBytes += d.length;
            if (stdoutBytes > MAX_YTDLP_JSON_STDOUT_BYTES) {
                killChildProcess(child);
                finishReject(new Error('Output metadata yt-dlp melebihi batas 2 MB'));
                return;
            }
            stdout += d.toString('utf8');
        });
        child.stderr.on('data', (d) => { stderr = (stderr + d.toString('utf8')).slice(-600); });
        const timer = setTimeout(() => {
            killChildProcess(child);
            finishReject(new Error(`yt-dlp timeout setelah ${Math.round(timeoutMs / 1000)} dtk`));
        }, timeoutMs);
        timer.unref();
        child.on('error', (err) => {
            finishReject(err);
        });
        child.on('close', (code) => {
            if (settled) return;
            if (code !== 0) {
                return finishReject(new Error(stderr.trim() || `yt-dlp exit ${code}`));
            }
            const firstJson = stdout.split(/\r?\n/).map((l) => l.trim()).find((l) => l.startsWith('{'));
            if (!firstJson) {
                return finishReject(new Error('yt-dlp tidak mengembalikan metadata JSON'));
            }
            try {
                finishResolve(JSON.parse(firstJson));
            } catch (err) {
                finishReject(new Error(`Metadata yt-dlp invalid: ${err.message}`));
            }
        });
    });
}

function runYtDlpDownloadVod(bin, url, maxHeight, outBasePath, timeoutMs = 90_000, options = {}) {
    const { signal, onSpawn } = options || {};
    if (signal?.aborted) {
        return Promise.reject(createAbortError());
    }
    return new Promise((resolve, reject) => {
        const h = Math.max(360, Number(maxHeight) || 360);
        // Prefer direct HTTPS single-file MP4 (audio muted via -an anyway, so zero muxing overhead)
        const formatExpr = `bestvideo[height<=${h}][ext=mp4][protocol^=http]/best[height<=${h}][ext=mp4][protocol^=http]/bestvideo[height<=${h}][ext=mp4]/best[height<=${h}][ext=mp4]/bestvideo[height<=${h}]/best[height<=${h}]/best`;
        const outTemplate = `${outBasePath}.%(ext)s`;
        const args = [
            ...buildYtDlpBaseArgs(),
            '--max-filesize', `${STREAM_CACHE_MAX_MB}M`,
            '-f', formatExpr,
            '-o', outTemplate,
            '--print', 'after_move:filepath',
            url,
        ];
        const child = spawn(bin, args, {
            cwd: PROJECT_ROOT,
            stdio: ['ignore', 'pipe', 'pipe'],
            shell: false,
            windowsHide: true,
        });
        if (typeof onSpawn === 'function') {
            try { onSpawn(child); } catch {}
        }

        let settled = false;
        let stdout = '';
        let stderr = '';

        const cleanup = () => {
            clearTimeout(timer);
            if (signal) signal.removeEventListener('abort', onAbort);
        };
        const finishResolve = (val) => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve(val);
        };
        const finishReject = (err) => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(err);
        };
        const onAbort = () => {
            killChildProcess(child);
            finishReject(createAbortError());
        };
        if (signal) {
            if (signal.aborted) {
                onAbort();
                return;
            }
            signal.addEventListener('abort', onAbort, { once: true });
        }

        child.stdout.on('data', (d) => { stdout = (stdout + d.toString('utf8')).slice(-8192); });
        child.stderr.on('data', (d) => { stderr = (stderr + d.toString('utf8')).slice(-2048); });
        const timer = setTimeout(() => {
            killChildProcess(child);
            finishReject(new Error(`Download video timeout setelah ${Math.round(timeoutMs / 1000)} dtk`));
        }, timeoutMs);
        timer.unref();
        child.on('error', (err) => {
            finishReject(err);
        });
        child.on('close', (code) => {
            if (settled) return;
            const combinedOut = `${stdout}\n${stderr}`;
            const hitMaxFilesize = /larger than max-filesize|exceeds? max-filesize|File is larger than/i.test(combinedOut);
            if (hitMaxFilesize) {
                return finishReject(new Error(`Video melebihi batas ukuran ${STREAM_CACHE_MAX_MB} MB`));
            }
            if (code !== 0) {
                return finishReject(new Error(stderr.trim() || `yt-dlp download exit ${code}`));
            }
            const printedPath = stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).pop();
            if (printedPath && fs.existsSync(printedPath)) {
                return finishResolve(printedPath);
            }
            // Fallback: scan directory for outBasePath.*
            const dir = path.dirname(outBasePath);
            const prefix = `${path.basename(outBasePath)}.`;
            if (fs.existsSync(dir)) {
                const found = fs.readdirSync(dir).find((n) => n.startsWith(prefix) && !n.endsWith('.part') && !n.endsWith('.tmp'));
                if (found) return finishResolve(path.join(dir, found));
            }
            finishReject(new Error('File video hasil download yt-dlp tidak ditemukan'));
        });
    });
}

function findCachedVodFile(cacheKey) {
    try {
        if (!fs.existsSync(STREAM_CACHE_DIR)) return null;
        const prefix = `${cacheKey}.`;
        const found = fs.readdirSync(STREAM_CACHE_DIR).find((n) => {
            if (!n.startsWith(prefix)) return false;
            const suffix = n.slice(prefix.length);
            if (!suffix || suffix.includes('.')) return false;
            return !n.endsWith('.part') && !n.endsWith('.tmp');
        });
        if (!found) return null;
        const full = path.join(STREAM_CACHE_DIR, found);
        const st = fs.statSync(full);
        return st.isFile() && st.size > 4096 ? full : null;
    } catch {
        return null;
    }
}

async function resolveYouTubeViaYtdlCore(url, maxHeight) {
    const ytdl = getYtdlCore();
    if (!ytdl) {
        throw new Error('@distube/ytdl-core tidak tersedia');
    }
    const ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36';
    const info = await withTimeout(
        ytdl.getInfo(url, {
            requestOptions: { headers: { 'User-Agent': ua } },
        }),
        25_000,
        'YouTube info'
    );
    const formats = Array.isArray(info?.formats) ? info.formats : [];
    const h = Math.max(360, Number(maxHeight) || 360);
    const isLive = Boolean(
        info?.videoDetails?.isLiveContent && info?.videoDetails?.liveBroadcastDetails?.isLiveNow
    );

    if (isLive) {
        const hlsFormats = formats
            .filter((f) => f && f.isHLS && f.url)
            .sort((a, b) => (Number(a.height) || 9999) - (Number(b.height) || 9999));
        const picked = hlsFormats.find((f) => (Number(f.height) || 0) >= Math.min(360, h)) || hlsFormats[0];
        if (picked?.url) {
            return { url: picked.url, isLive: true, title: info?.videoDetails?.title || '', headers: { 'User-Agent': ua } };
        }
    }

    const videoFormats = formats.filter((f) => f && f.hasVideo && f.url);
    const withinCap = videoFormats
        .filter((f) => (Number(f.height) || 0) > 0 && Number(f.height) <= h)
        .sort((a, b) => (Number(b.height) || 0) - (Number(a.height) || 0));
    const fallbackAsc = videoFormats
        .slice()
        .sort((a, b) => (Number(a.height) || 9999) - (Number(b.height) || 9999));
    const chosen = withinCap[0] || fallbackAsc[0];
    if (!chosen?.url) {
        throw new Error('Tidak menemukan format video YouTube yang bisa diputar');
    }
    return {
        url: chosen.url,
        isLive: isLive || isLiveStreamUrl(chosen.url),
        title: info?.videoDetails?.title || '',
        headers: { 'User-Agent': ua },
    };
}

function downloadVodToCacheShared(bin, input, maxHeight, cacheKey, logFn, options = {}) {
    const { signal, onSpawn } = options || {};
    if (signal?.aborted) {
        return Promise.reject(createAbortError());
    }

    let entry = inFlightDownloads.get(cacheKey);
    if (!entry) {
        const controller = new AbortController();
        const procs = new Set();
        const tempBaseName = `${cacheKey}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 6)}`;
        const tempBasePath = path.join(STREAM_CACHE_DIR, tempBaseName);

        const promise = (async () => {
            fs.mkdirSync(STREAM_CACHE_DIR, { recursive: true });
            try {
                const downloaded = await runYtDlpDownloadVod(bin, input, maxHeight, tempBasePath, 90_000, {
                    signal: controller.signal,
                    onSpawn: (child) => {
                        procs.add(child);
                        child.once('close', () => procs.delete(child));
                        child.once('error', () => procs.delete(child));
                        if (typeof onSpawn === 'function') {
                            try { onSpawn(child); } catch {}
                        }
                    },
                });
                const ext = path.extname(downloaded) || '.mp4';
                const finalPath = path.join(STREAM_CACHE_DIR, `${cacheKey}${ext}`);
                if (path.resolve(downloaded) !== path.resolve(finalPath)) {
                    try {
                        fs.renameSync(downloaded, finalPath);
                    } catch (renameErr) {
                        if (fs.existsSync(finalPath)) {
                            try { fs.unlinkSync(downloaded); } catch {}
                        } else {
                            throw renameErr;
                        }
                    }
                }
                pruneStreamCache(finalPath);
                return finalPath;
            } catch (err) {
                cleanupTempPrefixFiles(STREAM_CACHE_DIR, tempBaseName);
                throw err;
            } finally {
                inFlightDownloads.delete(cacheKey);
            }
        })();

        // Prevent unhandled rejection if all waiters aborted before the download finishes
        promise.catch(() => {});

        entry = { controller, procs, waiters: 0, promise };
        inFlightDownloads.set(cacheKey, entry);
    } else {
        logFn('Menunggu proses unduhan cache video yang sedang berjalan...');
    }

    entry.waiters += 1;

    if (!signal) {
        return entry.promise.finally(() => {
            entry.waiters = Math.max(0, entry.waiters - 1);
        });
    }

    return new Promise((resolve, reject) => {
        let settled = false;
        const onAbort = () => {
            if (settled) return;
            settled = true;
            entry.waiters = Math.max(0, entry.waiters - 1);
            if (entry.waiters <= 0) {
                try { entry.controller.abort(createAbortError()); } catch {}
                for (const p of entry.procs) killChildProcess(p);
            }
            reject(createAbortError());
        };
        if (signal.aborted) {
            onAbort();
            return;
        }
        signal.addEventListener('abort', onAbort, { once: true });

        entry.promise.then(
            (val) => {
                if (settled) return;
                settled = true;
                signal.removeEventListener('abort', onAbort);
                entry.waiters = Math.max(0, entry.waiters - 1);
                resolve(val);
            },
            (err) => {
                if (settled) return;
                settled = true;
                signal.removeEventListener('abort', onAbort);
                entry.waiters = Math.max(0, entry.waiters - 1);
                reject(err);
            }
        );
    });
}

async function resolveMediaSource(rawInput, preset, logFn = () => {}, options = {}) {
    const { signal, onSpawn } = options || {};
    const input = String(rawInput || '').trim();
    if (!input) return null;
    if (signal?.aborted) throw createAbortError();

    if (!isHttpUrl(input)) {
        const local = resolveCustomInput(input);
        return { input: local, isLive: isLiveStreamUrl(local), isHttp: false, headers: null };
    }

    await assertPublicHttpUrl(input);
    if (signal?.aborted) throw createAbortError();

    if (!needsExternalUrlResolve(input)) {
        return { input, isLive: isLiveStreamUrl(input), isHttp: true, headers: null };
    }

    const maxHeight = Math.max(360, Number(preset?.height) || 360);
    const cacheKey = crypto.createHash('sha1').update(`${input}|${maxHeight}`).digest('hex').slice(0, 16);
    const looksLikeLiveUrl = /youtube\.com\/live\/|twitch\.tv\/|kick\.com\//i.test(input);

    if (!looksLikeLiveUrl) {
        const cached = findCachedVodFile(cacheKey);
        if (cached) {
            logFn(`Menggunakan cache video lokal (${path.basename(cached)}) — loop 24/7 anti-403.`);
            return { input: cached, isLive: false, isHttp: false, headers: null, isCachedFile: true };
        }
        if (inFlightDownloads.has(cacheKey)) {
            const downloaded = await downloadVodToCacheShared('', input, maxHeight, cacheKey, logFn, { signal, onSpawn });
            const sizeMb = (fs.statSync(downloaded).size / 1024 / 1024).toFixed(1);
            logFn(`Video tersimpan di cache (${sizeMb} MB) — siap loop 24/7 tanpa 403.`);
            return { input: downloaded, isLive: false, isHttp: false, headers: null, isCachedFile: true };
        }
    }

    logFn(`Memeriksa stream (${isYouTubeUrl(input) ? 'YouTube' : 'yt-dlp'})...`);

    let lastErr = null;
    for (const bin of resolveYtDlpCandidates()) {
        if (signal?.aborted) throw createAbortError();
        try {
            const meta = await runYtDlpJson(bin, input, maxHeight, 35_000, { signal, onSpawn });
            if (signal?.aborted) throw createAbortError();
            const title = meta?.title ? String(meta.title).slice(0, 80) : '';
            const isLive = Boolean(meta?.is_live) || isLiveStreamUrl(meta?.url || '');

            if (isLive) {
                const directUrl = meta?.url;
                if (!directUrl || !isHttpUrl(directUrl)) {
                    throw new Error('Live stream URL tidak ditemukan di metadata yt-dlp');
                }
                await assertPublicHttpUrl(directUrl);
                logFn(`Live stream siap${title ? `: ${title}` : ''} (HLS/Live).`);
                return {
                    input: directUrl,
                    isLive: true,
                    isHttp: true,
                    headers: meta?.http_headers && typeof meta.http_headers === 'object' ? meta.http_headers : null,
                };
            }

            // VOD: download once to tmp/stream-cache so FFmpeg loops locally without googlevideo 403 or 6h expiry
            logFn(`Mengunduh cache video ${maxHeight}p${title ? ` (${title})` : ''}...`);
            const downloaded = await downloadVodToCacheShared(bin, input, maxHeight, cacheKey, logFn, { signal, onSpawn });
            const sizeMb = (fs.statSync(downloaded).size / 1024 / 1024).toFixed(1);
            logFn(`Video tersimpan di cache (${sizeMb} MB) — siap loop 24/7 tanpa 403.`);
            return { input: downloaded, isLive: false, isHttp: false, headers: null, isCachedFile: true };
        } catch (err) {
            if (signal?.aborted || err?.aborted) throw err;
            lastErr = err;
            if (err && (err.code === 'ENOENT' || err.code === 'EACCES')) {
                continue;
            }
            break;
        }
    }

    if (signal?.aborted) throw createAbortError();

    if (isYouTubeUrl(input)) {
        logFn(`yt-dlp gagal (${lastErr?.message || 'tidak tersedia'}), mencoba fallback ytdl-core...`);
        try {
            const res = await resolveYouTubeViaYtdlCore(input, maxHeight);
            if (signal?.aborted) throw createAbortError();
            await assertPublicHttpUrl(res.url);
            logFn(
                `YouTube stream siap${res.title ? `: ${res.title}` : ''} (${res.isLive ? 'Live' : 'VOD loop'}).`
            );
            return { input: res.url, isLive: res.isLive, isHttp: true, headers: res.headers || null };
        } catch (ytdlErr) {
            if (signal?.aborted || ytdlErr?.aborted) throw ytdlErr;
            throw new Error(
                `Gagal mengambil stream YouTube (yt-dlp: ${lastErr?.message || 'gagal'}; ytdl-core: ${ytdlErr.message})`
            );
        }
    }

    throw new Error(`Gagal mengambil stream URL via yt-dlp: ${lastErr?.message || 'unknown error'}`);
}

function buildFfmpegArgs(config, resolvedOverride = null) {
    const preset = PRESETS[config.preset] || PRESETS['ultra-light'];
    const { width, height, fps, bitrate, bitrateMax } = preset;
    const gop = String(Math.max(1, fps));
    const bufSize = `${Math.max(40, bitrate)}k`;

    if (config.customInput) {
        const resolvedInput = resolvedOverride?.input || resolveCustomInput(config.customInput);
        const live = resolvedOverride ? Boolean(resolvedOverride.isLive) : isLiveStreamUrl(resolvedInput);
        const http = resolvedOverride ? Boolean(resolvedOverride.isHttp) : isHttpUrl(resolvedInput);
        const inputFlags = [];

        if (http) {
            const hdrs = resolvedOverride?.headers;
            if (hdrs && typeof hdrs === 'object') {
                const ua = hdrs['User-Agent'] || hdrs['user-agent'];
                if (ua) inputFlags.push('-user_agent', String(ua));
                const extraLines = Object.entries(hdrs)
                    .filter(([k, v]) => k.toLowerCase() !== 'user-agent' && v != null && !/[\r\n]/.test(String(v)))
                    .map(([k, v]) => `${k}: ${v}`);
                if (extraLines.length > 0) {
                    inputFlags.push('-headers', `${extraLines.join('\r\n')}\r\n`);
                }
            }
            inputFlags.push('-reconnect', '1', '-reconnect_streamed', '1', '-reconnect_delay_max', '5');
            if (!live) {
                inputFlags.push('-reconnect_at_eof', '1');
            }
        }

        if (isStaticImageInput(resolvedInput)) {
            inputFlags.push('-re', '-loop', '1', '-framerate', String(fps));
        } else if (live) {
            // Live network streams (YouTube Live / HLS / RTMP / RTSP) must not use -re or -stream_loop -1
        } else {
            inputFlags.push('-re', '-stream_loop', '-1');
        }

        return [
            '-hide_banner',
            '-loglevel', 'error',
            ...inputFlags,
            '-i', resolvedInput,
            '-vf', `scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2,fps=${fps}`,
            '-c:v', 'libx264',
            '-preset', 'ultrafast',
            '-tune', 'zerolatency',
            '-b:v', `${bitrate}k`,
            '-maxrate:v', `${bitrateMax}k`,
            '-bufsize:v', bufSize,
            '-bf', '0',
            '-pix_fmt', 'yuv420p',
            '-g', gop,
            '-keyint_min', gop,
            '-an',
            '-f', 'nut',
            'pipe:1',
        ];
    }

    return [
        '-hide_banner',
        '-loglevel', 'error',
        '-re',
        '-f', 'lavfi',
        '-i', `color=c=${config.color}:s=${width}x${height}:r=${fps}`,
        '-c:v', 'libx264',
        '-preset', 'ultrafast',
        '-tune', 'zerolatency',
        '-b:v', `${bitrate}k`,
        '-maxrate:v', `${bitrateMax}k`,
        '-bufsize:v', bufSize,
        '-bf', '0',
        '-pix_fmt', 'yuv420p',
        '-g', gop,
        '-keyint_min', gop,
        '-an',
        '-f', 'nut',
        'pipe:1',
    ];
}

function matchesUploadedVideo(customInput, filename) {
    const raw = String(customInput || '').trim();
    const safeName = path.basename(String(filename || '').trim());
    if (!raw || !safeName) return false;
    const normalized = raw.replace(/\\/g, '/');
    if (normalized === `data/stream-videos/${safeName}`) return true;
    try {
        const resolvedInput = path.resolve(resolveCustomInput(raw));
        const expectedAbs = path.resolve(PROJECT_ROOT, 'data', 'stream-videos', safeName);
        if (process.platform === 'win32') {
            return resolvedInput.toLowerCase() === expectedAbs.toLowerCase();
        }
        return resolvedInput === expectedAbs;
    } catch {
        return false;
    }
}

async function cleanupConflictingVoiceModules(client, guildId, logFn = () => {}) {
    if (!client || !guildId) return;
    const gid = String(guildId);

    // 1. Stop Music / Lavalink ONLY in this guildId
    const hasMusicQueue = Boolean(
        client.queueManager
        && typeof client.queueManager.has === 'function'
        && client.queueManager.has(gid)
    );
    const isMusicOwner = voiceOwnership.getOwner(client, gid) === 'music';
    if (client.lavalink && (hasMusicQueue || isMusicOwner)) {
        if (typeof client.lavalink.destroyPlayer === 'function') {
            try {
                await client.lavalink.destroyPlayer(gid);
            } catch {}
        }
        if (client.queueManager && typeof client.queueManager.delete === 'function') {
            try { client.queueManager.delete(gid); } catch {}
        }
        if (client.lavalinkVoiceStates && typeof client.lavalinkVoiceStates === 'object') {
            try { delete client.lavalinkVoiceStates[gid]; } catch {}
        }
        voiceOwnership.release(client, gid, 'music');
        logFn(`Menghentikan Music/Lavalink di server ${gid} sebelum memulai Stream Badge.`);
    } else if (isMusicOwner) {
        if (client.queueManager && typeof client.queueManager.delete === 'function') {
            try { client.queueManager.delete(gid); } catch {}
        }
        if (client.lavalinkVoiceStates && typeof client.lavalinkVoiceStates === 'object') {
            try { delete client.lavalinkVoiceStates[gid]; } catch {}
        }
        voiceOwnership.release(client, gid, 'music');
    }

    // 2. Stop active Recorder session ONLY in this guildId
    try {
        const recService = require('../commands/recService');
        if (recService && typeof recService.getSession === 'function' && recService.getSession(client, gid)) {
            await recService.stopRecordingDirect(client, gid).catch(() => {});
            logFn(`Menghentikan sesi Recorder di server ${gid} sebelum memulai Stream Badge.`);
        }
    } catch {}

    // 3. Destroy any @discordjs/voice connection (Recorder / TTS) for (guildId, client.user.id)
    try {
        const { getVoiceConnection } = require('@discordjs/voice');
        if (typeof getVoiceConnection === 'function' && client.user?.id) {
            const existingConn = getVoiceConnection(gid, client.user.id);
            if (existingConn && typeof existingConn.destroy === 'function') {
                try { existingConn.destroy(); } catch {}
            }
        }
    } catch {}

    // 4. Clear TTS state ONLY in this guildId
    if (client.ttsMap && typeof client.ttsMap.delete === 'function') {
        try { client.ttsMap.delete(gid); } catch {}
    }

    voiceOwnership.release(client, gid, 'recorder');
    voiceOwnership.release(client, gid, 'tts');
}

function patchStreamerInstance(streamer, client) {
    if (!streamer || streamer.__hymnMultiDevicePatched) return streamer;
    streamer.__hymnMultiDevicePatched = true;

    if (typeof streamer.joinVoice === 'function') {
        const origJoinVoice = streamer.joinVoice.bind(streamer);
        streamer.joinVoice = function patchedJoinVoice(guildId, channelId) {
            this._lastGuildId = guildId ? String(guildId) : null;
            return origJoinVoice(guildId, channelId);
        };
    }

    // Replace signalLeaveVoice so it NEVER sends unscoped guild_id: null (which can
    // interfere with or disconnect the user's PC/mobile client or other servers).
    streamer.signalLeaveVoice = function patchedSignalLeaveVoice(explicitGuildId = null) {
        const targetGuildId = explicitGuildId
            || this.voiceConnection?.guildId
            || this._lastGuildId
            || null;
        if (!targetGuildId) return;
        voiceOwnership.sendVoiceState(client, targetGuildId, null, {
            selfMute: false,
            selfDeaf: false,
        });
    };

    // Guard Streamer's internal gateway event emitter against VOICE_STATE_UPDATE /
    // VOICE_SERVER_UPDATE packets from other Discord devices (PC/mobile) or other guilds.
    if (streamer._gatewayEmitter && typeof streamer._gatewayEmitter.emit === 'function') {
        const origEmit = streamer._gatewayEmitter.emit.bind(streamer._gatewayEmitter);
        streamer._gatewayEmitter.emit = function patchedGatewayEmit(eventName, d, ...rest) {
            if (eventName === 'VOICE_STATE_UPDATE' && d && typeof d === 'object') {
                const selfId = client?.user?.id;
                if (selfId && String(d.user_id || '') === String(selfId)) {
                    if (d.session_id && !voiceOwnership.isBotGatewaySession(client, d.session_id)) {
                        return false;
                    }
                    const activeGuildId = streamer.voiceConnection?.guildId || streamer._lastGuildId || null;
                    if (activeGuildId && d.guild_id && String(d.guild_id) !== String(activeGuildId)) {
                        return false;
                    }
                }
            } else if (eventName === 'VOICE_SERVER_UPDATE' && d && typeof d === 'object') {
                const activeGuildId = streamer.voiceConnection?.guildId || streamer._lastGuildId || null;
                if (activeGuildId && d.guild_id && String(d.guild_id) !== String(activeGuildId)) {
                    return false;
                }
            }
            return origEmit(eventName, d, ...rest);
        };
    }

    return streamer;
}

class StreamBadgeManager {
    constructor() {
        this.sessions = new Map();
        this.streamers = new WeakMap();
        this.streamerPromises = new WeakMap();
        this.voiceListeners = new WeakMap();
        this.accountLocks = new Map();
    }

    withAccountLock(accountIndex, fn) {
        const key = accountKey(accountIndex);
        const prev = this.accountLocks.get(key) || Promise.resolve();
        const run = prev.then(() => fn(), () => fn());
        const tail = run.then(() => {}, () => {});
        this.accountLocks.set(key, tail);
        tail.finally(() => {
            if (this.accountLocks.get(key) === tail) {
                this.accountLocks.delete(key);
            }
        });
        return run;
    }

    isVideoInUse(filename) {
        const safeName = path.basename(String(filename || '').trim());
        if (!safeName) return false;
        for (const session of this.sessions.values()) {
            const active = Boolean(
                session.shouldRun
                || session.status === 'streaming'
                || session.status === 'connecting'
                || session.status === 'reconnecting'
            );
            if (!active) continue;
            const cfg = this.getConfig(session.key);
            if (matchesUploadedVideo(cfg.customInput, safeName)) {
                return true;
            }
        }
        return false;
    }

    clearVideoReference(filename) {
        const safeName = path.basename(String(filename || '').trim());
        if (!safeName) return 0;
        let cleared = 0;
        store.update((data) => {
            if (!data.accounts || typeof data.accounts !== 'object') return;
            for (const key of Object.keys(data.accounts)) {
                const acc = data.accounts[key];
                if (acc && matchesUploadedVideo(acc.customInput, safeName)) {
                    acc.customInput = '';
                    cleared += 1;
                }
            }
        });
        if (cleared > 0) store.flush();
        return cleared;
    }

    getConfig(accountIndex) {
        const key = accountKey(accountIndex);
        const data = store.get();
        return normalizeAccountConfig(data.accounts?.[key]);
    }

    saveConfig(accountIndex, patch = {}) {
        const key = accountKey(accountIndex);
        let updated = null;
        store.update((data) => {
            if (!data.accounts || typeof data.accounts !== 'object') data.accounts = {};
            const current = normalizeAccountConfig(data.accounts[key]);
            updated = normalizeAccountConfig({ ...current, ...patch });
            data.accounts[key] = updated;
        });
        return updated;
    }

    resetStats(accountIndex) {
        const key = accountKey(accountIndex);
        const session = this.getOrCreateSession(accountIndex);
        if (session.streamingSince) {
            session.streamingSince = Date.now();
            session.flushedAt = Date.now();
        }
        const saved = this.saveConfig(key, { totalStreamMs: 0 });
        store.flush();
        return saved;
    }

    getOrCreateSession(accountIndex) {
        const key = accountKey(accountIndex);
        if (!this.sessions.has(key)) {
            this.sessions.set(key, {
                key,
                status: 'idle', // idle | connecting | streaming | reconnecting | error
                shouldRun: false,
                client: null,
                guildId: '',
                channelId: '',
                guildName: '',
                channelName: '',
                startedAt: null,
                streamingSince: null,
                flushedAt: null,
                reconnectCount: 0,
                lastError: null,
                logs: [],
                abortController: null,
                ffmpegProc: null,
                helperProcs: new Set(),
                activeCacheFile: null,
                autoStartTimer: null,
                reconnectTimer: null,
                statsTimer: null,
                handshakeTimer: null,
                healthTimer: null,
                runToken: 0,
            });
        }
        return this.sessions.get(key);
    }

    addLog(accountIndex, message) {
        const session = this.getOrCreateSession(accountIndex);
        const time = new Date().toLocaleTimeString();
        const line = `[${time}] ${message}`;
        session.logs.push(line);
        if (session.logs.length > MAX_LOG_LINES) {
            session.logs.splice(0, session.logs.length - MAX_LOG_LINES);
        }
    }

    clearLogs(accountIndex) {
        const session = this.getOrCreateSession(accountIndex);
        session.logs = [];
        this.addLog(accountIndex, 'Logs cleared.');
    }

    flushElapsed(accountIndex) {
        const session = this.getOrCreateSession(accountIndex);
        if (!session.streamingSince) return;
        const now = Date.now();
        const base = session.flushedAt || session.streamingSince;
        const delta = Math.max(0, now - base);
        if (delta > 0) {
            const current = this.getConfig(accountIndex);
            this.saveConfig(accountIndex, {
                totalStreamMs: current.totalStreamMs + delta,
            });
            session.flushedAt = now;
        }
    }

    getStatus(accountIndex, client = null) {
        const session = this.getOrCreateSession(accountIndex);
        const config = this.getConfig(accountIndex);
        const ffmpeg = resolveFfmpeg();

        const targetGuildId = session.guildId || config.guildId;
        const targetChannelId = session.channelId || config.channelId;

        let guildName = session.guildName;
        let channelName = session.channelName;

        const activeClient = client || session.client;
        if (activeClient && targetGuildId) {
            const guild = activeClient.guilds?.cache?.get(targetGuildId);
            if (guild) {
                guildName = guild.name;
                if (targetChannelId) {
                    const ch = guild.channels?.cache?.get(targetChannelId);
                    if (ch) channelName = ch.name;
                }
            }
        }

        const now = Date.now();
        const sessionElapsedMs = session.streamingSince ? Math.max(0, now - session.streamingSince) : 0;
        const unflushedMs = session.streamingSince
            ? Math.max(0, now - (session.flushedAt || session.streamingSince))
            : 0;

        return {
            status: session.status,
            isRunning: session.shouldRun || session.status === 'connecting' || session.status === 'streaming' || session.status === 'reconnecting',
            guildId: targetGuildId,
            channelId: targetChannelId,
            guildName: guildName || '',
            channelName: channelName || '',
            startedAt: session.startedAt,
            sessionElapsedMs,
            totalStreamMs: config.totalStreamMs + unflushedMs,
            reconnectCount: session.reconnectCount,
            lastError: session.lastError,
            ffmpegAvailable: ffmpeg.available,
            ffmpegPath: ffmpeg.path,
            config,
            presets: Object.values(PRESETS),
            logs: session.logs.slice(),
        };
    }

    async getOrCreateStreamer(client, logFn) {
        if (this.streamers.has(client)) {
            return patchStreamerInstance(this.streamers.get(client), client);
        }
        if (this.streamerPromises.has(client)) {
            return this.streamerPromises.get(client);
        }
        const pending = (async () => {
            const lib = await loadVideoStreamLib(logFn);
            if (this.streamers.has(client)) {
                return patchStreamerInstance(this.streamers.get(client), client);
            }
            const streamer = patchStreamerInstance(new lib.Streamer(client), client);
            this.streamers.set(client, streamer);
            return streamer;
        })().finally(() => {
            this.streamerPromises.delete(client);
        });
        this.streamerPromises.set(client, pending);
        return pending;
    }

    ensureVoiceStateWatcher(client, accountIndex) {
        if (this.voiceListeners.has(client)) return;
        const handler = (oldState, newState) => {
            if (!client.user || newState.id !== client.user.id) return;
            const session = this.getOrCreateSession(accountIndex);
            if (!session.shouldRun || session.status !== 'streaming') return;
            if (newState.guild?.id !== session.guildId) return;

            // Ignore voice state updates from another Discord device (PC/mobile) whose
            // gateway session_id differs from the selfbot's own shard session, unless it
            // is a disconnect/kick of the selfbot's own gateway session.
            const newSid = typeof newState?.sessionId === 'string' ? newState.sessionId.trim() : '';
            const oldSid = typeof oldState?.sessionId === 'string' ? oldState.sessionId.trim() : '';
            const isBotOwnDisconnect = !newState?.channelId
                && (newSid
                    ? voiceOwnership.isBotGatewaySession(client, newSid)
                    : (!oldSid || voiceOwnership.isBotGatewaySession(client, oldSid)));
            if (newSid && !voiceOwnership.isBotGatewaySession(client, newSid) && !isBotOwnDisconnect) {
                return;
            }
            if (!newSid && oldSid && !voiceOwnership.isBotGatewaySession(client, oldSid)) {
                return;
            }

            const leftTarget = newState.channelId !== session.channelId;
            const cfg = this.getConfig(accountIndex);
            const streamDropped = cfg.streamType === 'go-live' && Boolean(oldState?.streaming) && !newState.streaming;

            if (leftTarget) {
                this.addLog(accountIndex, 'Terputus / dipindahkan dari voice channel.');
                this.triggerReconnectIfNeeded(accountIndex, 'Disconnected from voice channel');
            } else if (streamDropped) {
                this.addLog(accountIndex, 'Sesi Go Live berhenti secara eksternal.');
                this.triggerReconnectIfNeeded(accountIndex, 'Go Live stream stopped externally');
            }
        };
        client.on('voiceStateUpdate', handler);
        this.voiceListeners.set(client, handler);
    }

    cleanupRuntime(session, { leaveVoice = false, forceImmediate = false, preserveCacheFile = false } = {}) {
        if (session.statsTimer) {
            clearInterval(session.statsTimer);
            session.statsTimer = null;
        }
        if (session.handshakeTimer) {
            clearInterval(session.handshakeTimer);
            session.handshakeTimer = null;
        }
        if (session.healthTimer) {
            clearInterval(session.healthTimer);
            session.healthTimer = null;
        }
        if (session.abortController) {
            try { session.abortController.abort(createAbortError('Stream stopped')); } catch {}
            session.abortController = null;
        }
        if (session.helperProcs && session.helperProcs.size > 0) {
            for (const proc of session.helperProcs) {
                killChildProcess(proc, { forceImmediate });
            }
            session.helperProcs.clear();
        }
        if (session.ffmpegProc) {
            const proc = session.ffmpegProc;
            session.ffmpegProc = null;
            killChildProcess(proc, { forceImmediate });
        }
        if (!preserveCacheFile) {
            session.activeCacheFile = null;
        }

        const streamer = session.client ? this.streamers.get(session.client) : null;
        const guildId = session.guildId || streamer?.voiceConnection?.guildId || streamer?._lastGuildId || '';
        if (streamer) {
            try { streamer.stopStream(); } catch {}
            try { streamer.signalVideo(false); } catch {}
            if (leaveVoice) {
                // Close voiceConnection + internal Streamer references directly instead of
                // relying on unpatched streamer.leaveVoice() (which broadcasts guild_id: null).
                try { streamer.voiceConnection?.stop(); } catch {}
                try {
                    if ('_voiceConnection' in streamer) {
                        streamer._voiceConnection = undefined;
                    } else {
                        streamer.voiceConnection = undefined;
                    }
                } catch {}
                try {
                    streamer._gatewayEmitter?.removeAllListeners('VOICE_STATE_UPDATE');
                    streamer._gatewayEmitter?.removeAllListeners('VOICE_SERVER_UPDATE');
                } catch {}
                if (guildId && session.client) {
                    try {
                        voiceOwnership.sendVoiceState(session.client, guildId, null);
                    } catch {}
                }
            }
        } else if (leaveVoice && guildId && session.client) {
            try {
                voiceOwnership.sendVoiceState(session.client, guildId, null);
            } catch {}
        }
        if (leaveVoice && guildId && session.client) {
            voiceOwnership.release(session.client, guildId, 'stream');
        }
    }

    start(client, accountIndex, overrides = {}) {
        return this.withAccountLock(accountIndex, () =>
            this._startUnlocked(client, accountKey(accountIndex), overrides)
        );
    }

    async _startUnlocked(client, key, overrides = {}) {
        if (!client || !client.user) {
            throw new Error('Akun Discord belum siap / belum login.');
        }

        const session = this.getOrCreateSession(key);
        if (session.autoStartTimer) {
            clearTimeout(session.autoStartTimer);
            session.autoStartTimer = null;
        }

        const config = this.saveConfig(key, overrides);

        if (!config.guildId || !config.channelId) {
            throw new Error('Guild ID dan Voice Channel ID wajib diisi.');
        }

        const guild = client.guilds?.cache?.get(config.guildId);
        if (!guild) {
            throw new Error(`Server (${config.guildId}) tidak ditemukan di akun ini.`);
        }
        const channel = guild.channels?.cache?.get(config.channelId);
        if (!channel) {
            throw new Error(`Voice Channel (${config.channelId}) tidak ditemukan di server ${guild.name}.`);
        }
        if (channel.type !== 'GUILD_VOICE') {
            throw new Error(
                channel.type === 'GUILD_STAGE_VOICE'
                    ? `Channel #${channel.name} adalah Stage Channel — Go Live hanya didukung di Voice Channel biasa.`
                    : `Channel #${channel.name} bukan Voice Channel.`
            );
        }

        // Auto-repair ffmpeg-static if missing before failing FFmpeg check
        let ffmpeg = resolveFfmpeg();
        if (!ffmpeg.available) {
            try {
                await ensureNativeStreamingDeps((msg) => this.addLog(key, msg));
            } catch {}
            ffmpeg = resolveFfmpeg();
        }
        if (!ffmpeg.available) {
            throw new Error('FFmpeg tidak ditemukan. Pastikan ffmpeg-static atau ffmpeg sistem tersedia.');
        }

        if (session.shouldRun || session.status === 'streaming' || session.status === 'connecting' || session.status === 'reconnecting') {
            this._stopUnlocked(key, { silent: true });
        }

        // Clean up conflicting bot voice modules ONLY in this target guild, then claim ownership.
        await cleanupConflictingVoiceModules(client, guild.id, (msg) => this.addLog(key, msg));
        voiceOwnership.claim(client, guild.id, 'stream', channel.id);

        session.client = client;
        session.guildId = guild.id;
        session.channelId = channel.id;
        session.guildName = guild.name;
        session.channelName = channel.name;
        session.shouldRun = true;
        session.reconnectCount = 0;
        session.lastError = null;
        session.startedAt = Date.now();
        session.runToken += 1;

        this.saveConfig(key, { lastStartedAt: session.startedAt });
        this.ensureVoiceStateWatcher(client, key);

        const preset = PRESETS[config.preset] || PRESETS['ultra-light'];
        this.addLog(key, `Memulai stream (${config.streamType}, ${preset.id}) di ${guild.name} / #${channel.name}...`);

        const token = session.runToken;
        void this.runStreamCycle(key, token);

        return this.getStatus(key, client);
    }

    async runStreamCycle(accountIndex, runToken) {
        const session = this.getOrCreateSession(accountIndex);
        if (!session.shouldRun || session.runToken !== runToken) return;

        const config = this.getConfig(accountIndex);
        const preset = PRESETS[config.preset] || PRESETS['ultra-light'];
        const ffmpeg = resolveFfmpeg();

        if (!ffmpeg.available || !ffmpeg.path) {
            session.status = 'error';
            session.shouldRun = false;
            session.lastError = 'FFmpeg binary tidak tersedia.';
            if (session.client && session.guildId) {
                voiceOwnership.release(session.client, session.guildId, 'stream');
            }
            this.addLog(accountIndex, `Error: ${session.lastError}`);
            return;
        }

        session.status = session.reconnectCount > 0 ? 'reconnecting' : 'connecting';
        session.lastError = null;

        try {
            const logFn = (msg) => this.addLog(accountIndex, msg);
            const resolveAbortController = new AbortController();
            session.abortController = resolveAbortController;

            const trackHelperProc = (child) => {
                if (!child) return;
                session.helperProcs.add(child);
                child.once('close', () => session.helperProcs.delete(child));
                child.once('error', () => session.helperProcs.delete(child));
            };

            const resolvedSource = config.customInput
                ? await resolveMediaSource(config.customInput, preset, logFn, {
                    signal: resolveAbortController.signal,
                    onSpawn: trackHelperProc,
                })
                : null;
            if (!session.shouldRun || session.runToken !== runToken || resolveAbortController.signal.aborted) return;

            session.activeCacheFile = resolvedSource?.isCachedFile ? resolvedSource.input : null;

            const lib = await loadVideoStreamLib(logFn);
            if (!session.shouldRun || session.runToken !== runToken || resolveAbortController.signal.aborted) return;

            const streamer = await this.getOrCreateStreamer(session.client, logFn);
            if (!session.shouldRun || session.runToken !== runToken || resolveAbortController.signal.aborted) return;

            this.cleanupRuntime(session, { leaveVoice: false, preserveCacheFile: true });
            if (streamer.voiceConnection) {
                const prevConnGuildId = streamer.voiceConnection.guildId || streamer._lastGuildId || '';
                try { streamer.voiceConnection.stop(); } catch {}
                try {
                    if ('_voiceConnection' in streamer) {
                        streamer._voiceConnection = undefined;
                    } else {
                        streamer.voiceConnection = undefined;
                    }
                } catch {}
                try {
                    streamer._gatewayEmitter?.removeAllListeners('VOICE_STATE_UPDATE');
                    streamer._gatewayEmitter?.removeAllListeners('VOICE_SERVER_UPDATE');
                } catch {}
                if (prevConnGuildId && String(prevConnGuildId) !== String(session.guildId)) {
                    try { voiceOwnership.sendVoiceState(session.client, prevConnGuildId, null); } catch {}
                }
            }

            const abortController = new AbortController();
            session.abortController = abortController;

            // Ensure conflicting modules in this guild are cleaned and ownership is claimed before joinVoice
            if (voiceOwnership.getOwner(session.client, session.guildId) !== 'stream') {
                await cleanupConflictingVoiceModules(session.client, session.guildId, logFn);
                if (!session.shouldRun || session.runToken !== runToken || abortController.signal.aborted) return;
                voiceOwnership.claim(session.client, session.guildId, 'stream', session.channelId);
            }

            this.addLog(accountIndex, `Menghubungkan ke VC #${session.channelName} (${session.channelId})...`);
            const joinAbortPromise = new Promise((_, reject) => {
                if (abortController.signal.aborted) return reject(createAbortError());
                abortController.signal.addEventListener('abort', () => reject(createAbortError()), { once: true });
            });
            const joinPromise = withTimeout(
                streamer.joinVoice(session.guildId, session.channelId),
                CONNECT_TIMEOUT_MS,
                'Join Voice'
            );
            joinPromise.catch(() => {});
            await Promise.race([joinPromise, joinAbortPromise]);

            if (!session.shouldRun || session.runToken !== runToken || abortController.signal.aborted) {
                this.cleanupRuntime(session, { leaveVoice: true });
                return;
            }

            let cycleAbortReason = null;
            const abortCycle = (reason) => {
                if (!cycleAbortReason && reason) cycleAbortReason = reason;
                if (session.ffmpegProc) {
                    const p = session.ffmpegProc;
                    session.ffmpegProc = null;
                    killChildProcess(p);
                }
                try { abortController.abort(new Error(reason || 'Stream aborted')); } catch {}
            };

            const ffmpegArgs = buildFfmpegArgs(config, resolvedSource);
            const proc = spawn(ffmpeg.path, ffmpegArgs, {
                stdio: ['ignore', 'pipe', 'pipe'],
                shell: false,
                windowsHide: true,
            });
            session.ffmpegProc = proc;

            let stderrTail = '';
            proc.stderr.on('data', (chunk) => {
                stderrTail = (stderrTail + chunk.toString('utf8')).slice(-500);
            });

            proc.on('error', (err) => {
                if (session.runToken !== runToken) return;
                const reason = `FFmpeg spawn error: ${err.message}`;
                this.addLog(accountIndex, reason);
                abortCycle(reason);
            });

            proc.on('exit', (code, signal) => {
                if (session.runToken !== runToken || !session.shouldRun) return;
                if (code !== 0 && code !== null) {
                    const detail = stderrTail.trim() ? ` (${stderrTail.trim().split('\n').pop()})` : '';
                    const reason = `FFmpeg berhenti dengan exit code ${code}${detail}`;
                    this.addLog(accountIndex, reason);
                    abortCycle(reason);
                } else if (signal && signal !== 'SIGTERM' && signal !== 'SIGKILL') {
                    const reason = `FFmpeg berhenti karena signal ${signal}`;
                    this.addLog(accountIndex, reason);
                    abortCycle(reason);
                }
            });

            const playStartedAt = Date.now();
            const handshakeDeadline = playStartedAt + STREAM_HANDSHAKE_TIMEOUT_MS;
            let establishedAt = null;
            let unhealthyStrikes = 0;

            const isMediaReady = () => {
                const vc = streamer.voiceConnection;
                const mediaConn = config.streamType === 'go-live' ? vc?.streamConnection : vc;
                return Boolean(
                    vc
                    && mediaConn
                    && mediaConn._closed !== true
                    && mediaConn.webRtcConn?.ready === true
                );
            };

            const markEstablished = () => {
                if (establishedAt !== null) return;
                establishedAt = Date.now();
                unhealthyStrikes = 0;
                session.status = 'streaming';
                session.streamingSince = establishedAt;
                session.flushedAt = establishedAt;
                session.lastError = null;
                if (session.handshakeTimer) {
                    clearInterval(session.handshakeTimer);
                    session.handshakeTimer = null;
                }
                this.addLog(
                    accountIndex,
                    `LIVE aktif (${config.streamType}) · ${preset.width}×${preset.height} @ ${preset.fps} FPS (${preset.bitrate} kbps)`
                );
            };

            session.handshakeTimer = setInterval(() => {
                if (!session.shouldRun || session.runToken !== runToken) {
                    if (session.handshakeTimer) {
                        clearInterval(session.handshakeTimer);
                        session.handshakeTimer = null;
                    }
                    return;
                }
                if (isMediaReady()) {
                    markEstablished();
                    return;
                }
                if (Date.now() >= handshakeDeadline) {
                    const reason = 'Handshake stream WebRTC timeout (35 dtk)';
                    this.addLog(accountIndex, `${reason} — mencoba ulang...`);
                    if (session.handshakeTimer) {
                        clearInterval(session.handshakeTimer);
                        session.handshakeTimer = null;
                    }
                    abortCycle(reason);
                }
            }, STREAM_HANDSHAKE_POLL_MS);
            session.handshakeTimer.unref();

            session.statsTimer = setInterval(() => {
                this.flushElapsed(accountIndex);
                if (establishedAt !== null && session.reconnectCount > 0 && Date.now() - establishedAt >= STABLE_RECONNECT_RESET_MS) {
                    session.reconnectCount = 0;
                }
            }, STATS_FLUSH_INTERVAL_MS);
            session.statsTimer.unref();

            // Watchdog for silent WebRTC / voice WS death (requires 2 consecutive unhealthy polls)
            session.healthTimer = setInterval(() => {
                if (!session.shouldRun || session.runToken !== runToken) return;
                if (establishedAt === null) {
                    if (isMediaReady()) {
                        markEstablished();
                    } else if (Date.now() >= handshakeDeadline) {
                        const reason = 'Handshake stream WebRTC timeout (35 dtk)';
                        this.addLog(accountIndex, `${reason} — mencoba ulang...`);
                        abortCycle(reason);
                    }
                    return;
                }
                if (Date.now() - establishedAt < STREAM_HEALTH_GRACE_MS) return;

                const vc = streamer.voiceConnection;
                const mediaConn = config.streamType === 'go-live' ? vc?.streamConnection : vc;
                const dead = !vc || !mediaConn || mediaConn._closed === true || mediaConn.webRtcConn?.ready === false;
                if (dead) {
                    unhealthyStrikes += 1;
                    if (unhealthyStrikes >= 2) {
                        const reason = 'Koneksi WebRTC/Voice terputus (silent disconnect)';
                        this.addLog(accountIndex, reason);
                        abortCycle(reason);
                    }
                } else {
                    unhealthyStrikes = 0;
                }
            }, STREAM_HEALTH_POLL_MS);
            session.healthTimer.unref();

            const playPromise = Promise.resolve().then(() => lib.playStream(
                proc.stdout,
                streamer,
                {
                    type: config.streamType,
                    format: 'nut',
                    width: preset.width,
                    height: preset.height,
                    frameRate: preset.fps,
                    streamPreview: false,
                },
                abortController.signal
            ));
            const abortPromise = new Promise((resolve) => {
                if (abortController.signal.aborted) return resolve('aborted');
                abortController.signal.addEventListener('abort', () => resolve('aborted'), { once: true });
            });

            try {
                await Promise.race([playPromise, abortPromise]);
            } finally {
                playPromise.catch(() => {});
            }

            if (session.shouldRun && session.runToken === runToken) {
                if (establishedAt !== null) {
                    this.flushElapsed(accountIndex);
                }
                session.streamingSince = null;
                session.flushedAt = null;
                this.triggerReconnectIfNeeded(accountIndex, cycleAbortReason || 'Stream berakhir tak terduga');
            }
        } catch (err) {
            if (!session.shouldRun || session.runToken !== runToken) return;
            this.flushElapsed(accountIndex);
            session.streamingSince = null;
            session.flushedAt = null;
            const message = err && err.message ? err.message : String(err);
            session.lastError = message;
            this.addLog(accountIndex, `Stream error: ${message}`);
            this.cleanupRuntime(session, { leaveVoice: true });
            if (err && err.fatal) {
                session.shouldRun = false;
                session.status = 'error';
                this.addLog(accountIndex, 'Error fatal (dependency native hilang) — auto-reconnect dihentikan.');
                return;
            }
            this.triggerReconnectIfNeeded(accountIndex, message);
        }
    }

    triggerReconnectIfNeeded(accountIndex, reason) {
        const session = this.getOrCreateSession(accountIndex);
        if (!session.shouldRun) return;

        // Invalidate the current runToken immediately so a resolving playStream() cannot double-trigger reconnect
        session.runToken += 1;

        const config = this.getConfig(accountIndex);
        this.flushElapsed(accountIndex);
        session.streamingSince = null;
        session.flushedAt = null;
        this.cleanupRuntime(session, { leaveVoice: true });

        if (!config.autoReconnect) {
            session.shouldRun = false;
            session.status = 'error';
            session.lastError = reason;
            this.addLog(accountIndex, `Auto-reconnect nonaktif. Stream dihentikan (${reason}).`);
            return;
        }

        if (session.reconnectTimer) return;

        session.reconnectCount += 1;
        session.status = 'reconnecting';
        session.lastError = reason;

        const delayMs = Math.min(30_000, 5_000 * Math.pow(2, Math.min(3, session.reconnectCount - 1)));
        this.addLog(
            accountIndex,
            `Auto-reconnect #${session.reconnectCount} dalam ${Math.round(delayMs / 1000)} dtk (${reason})...`
        );

        const token = session.runToken;
        session.reconnectTimer = setTimeout(() => {
            session.reconnectTimer = null;
            if (!session.shouldRun || session.runToken !== token) return;
            void this.runStreamCycle(accountIndex, token);
        }, delayMs);
        session.reconnectTimer.unref();
    }

    stop(accountIndex, options = {}) {
        return this.withAccountLock(accountIndex, () =>
            this._stopUnlocked(accountKey(accountIndex), options)
        );
    }

    _stopUnlocked(key, options = {}) {
        const session = this.getOrCreateSession(key);
        const streamer = session.client ? this.streamers.get(session.client) : null;
        const wasActive = Boolean(
            session.shouldRun
            || session.status === 'streaming'
            || session.status === 'connecting'
            || session.status === 'reconnecting'
            || session.ffmpegProc
            || streamer?.voiceConnection
        );

        session.shouldRun = false;
        session.runToken += 1;

        if (session.autoStartTimer) {
            clearTimeout(session.autoStartTimer);
            session.autoStartTimer = null;
        }
        if (session.reconnectTimer) {
            clearTimeout(session.reconnectTimer);
            session.reconnectTimer = null;
        }

        const prevGuildId = session.guildId || streamer?.voiceConnection?.guildId || streamer?._lastGuildId || '';

        this.flushElapsed(key);
        store.flush();
        session.streamingSince = null;
        session.flushedAt = null;
        this.cleanupRuntime(session, {
            leaveVoice: wasActive,
            forceImmediate: Boolean(options.forceImmediate),
        });
        if (session.client && prevGuildId) {
            voiceOwnership.release(session.client, prevGuildId, 'stream');
        }

        session.guildId = '';
        session.channelId = '';
        session.guildName = '';
        session.channelName = '';
        session.status = 'idle';
        session.startedAt = null;

        if (!options.silent) {
            this.addLog(key, wasActive
                ? 'Stream dihentikan dan keluar dari voice channel.'
                : 'Stream sudah dalam kondisi idle.');
        }

        return this.getStatus(key, session.client);
    }

    stopAll(options = {}) {
        const forceImmediate = Boolean(options && options.forceImmediate);
        for (const key of this.sessions.keys()) {
            this._stopUnlocked(key, { silent: true, forceImmediate });
        }
        for (const entry of inFlightDownloads.values()) {
            try { entry.controller.abort(createAbortError('Shutdown')); } catch {}
            for (const proc of entry.procs) {
                killChildProcess(proc, { forceImmediate });
            }
            entry.procs.clear();
        }
        store.flush();
    }

    maybeAutoStart(client, accountIndex) {
        const config = this.getConfig(accountIndex);
        if (!config.autoStart || !config.guildId || !config.channelId) return;
        const session = this.getOrCreateSession(accountIndex);
        if (session.autoStartTimer) {
            clearTimeout(session.autoStartTimer);
            session.autoStartTimer = null;
        }
        this.addLog(accountIndex, 'Auto-start aktif — memulai stream dalam 5 dtk...');
        session.autoStartTimer = setTimeout(() => {
            session.autoStartTimer = null;
            this.start(client, accountIndex).catch((err) => {
                this.addLog(accountIndex, `Auto-start gagal: ${err.message}`);
            });
        }, 5_000);
        session.autoStartTimer.unref();
    }
}

const manager = new StreamBadgeManager();

module.exports = {
    manager,
    PRESETS,
    resolveFfmpeg,
    buildFfmpegArgs,
    normalizeAccountConfig,
    ensureNativeStreamingDeps,
    isYouTubeUrl,
    needsExternalUrlResolve,
    resolveMediaSource,
    patchStreamerInstance,
    cleanupConflictingVoiceModules,
};
