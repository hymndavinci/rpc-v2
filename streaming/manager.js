'use strict';

const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const { getStore } = require('../utils/jsonStore');
const voiceOwnership = require('../utils/voiceOwnership');
const alertManager = require('../utils/alertManager');

let ffmpegStaticPath = null;
try {
    ffmpegStaticPath = require('ffmpeg-static');
} catch {
    ffmpegStaticPath = null;
}

const PROJECT_ROOT = path.join(__dirname, '..');
const DATA_PATH = path.join(PROJECT_ROOT, 'data', 'stream-badge.json');
const DEFAULT_VIDEO_REL = 'data/stream-default.mp4';
const DEFAULT_VIDEO_ABS = path.resolve(PROJECT_ROOT, DEFAULT_VIDEO_REL);
const STREAM_VIDEOS_DIR = path.resolve(PROJECT_ROOT, 'data', 'stream-videos');
const ALLOWED_MEDIA_EXTS = new Set(['.mp4', '.webm', '.mkv', '.mov', '.gif', '.png', '.jpg', '.jpeg', '.webp']);
const STREAM_URL_UNSUPPORTED_ERROR = 'Stream URL tidak didukung; pilih Solid Color atau video lokal/upload.';
const FFMPEG_ENV_ALLOWLIST = ['PATH', 'HOME', 'USERPROFILE', 'TMPDIR', 'TEMP', 'TMP', 'LANG', 'SYSTEMROOT'];

const MAX_LOG_LINES = 300;
const STATS_FLUSH_INTERVAL_MS = 60_000;
const CONNECT_TIMEOUT_MS = 25_000;
const STREAM_HEALTH_POLL_MS = 10_000;
const STREAM_HANDSHAKE_POLL_MS = 1_000;
const STREAM_HANDSHAKE_TIMEOUT_MS = 35_000;
const STREAM_HEALTH_GRACE_MS = 20_000;
const STABLE_RECONNECT_RESET_MS = 60_000;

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

function buildMinimalFfmpegEnv(srcEnv = process.env) {
    const out = {};
    for (const key of FFMPEG_ENV_ALLOWLIST) {
        if (srcEnv && typeof srcEnv[key] === 'string' && srcEnv[key].length > 0) {
            out[key] = srcEnv[key];
        }
    }
    return out;
}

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

function isExecutableFile(filePath) {
    if (!filePath) return false;
    try {
        const st = fs.statSync(filePath);
        if (!st.isFile()) return false;
        if (process.platform !== 'win32') {
            fs.accessSync(filePath, fs.constants.X_OK);
        }
        return true;
    } catch {
        return false;
    }
}

function findExecutableInPath(cmd) {
    const envPath = process.env.PATH || '';
    const dirs = envPath.split(path.delimiter).filter(Boolean);
    const exts = process.platform === 'win32'
        ? (process.env.PATHEXT || '.EXE;.CMD;.BAT').split(';').filter(Boolean)
        : [''];
    for (const dir of dirs) {
        for (const ext of exts) {
            const name = (ext && !cmd.toLowerCase().endsWith(ext.toLowerCase())) ? `${cmd}${ext}` : cmd;
            const full = path.join(dir, name);
            if (isExecutableFile(full)) return full;
        }
    }
    return null;
}

function resolveCandidateBinary(candidate) {
    if (!candidate) return null;
    const trimmed = String(candidate).trim();
    if (!trimmed) return null;
    if (path.isAbsolute(trimmed) || trimmed.includes('/') || trimmed.includes('\\')) {
        return isExecutableFile(trimmed) ? trimmed : null;
    }
    return findExecutableInPath(trimmed);
}

let cachedFfmpegInfo = null;
function resolveFfmpeg() {
    // Cached lightweight fs check so getStatus() never stalls the event loop with spawnSync.
    if (cachedFfmpegInfo && (cachedFfmpegInfo.available || cachedFfmpegInfo.checkedAt > Date.now() - 60_000)) {
        return cachedFfmpegInfo;
    }

    const candidates = [];
    if (process.env.FFMPEG_PATH) candidates.push(process.env.FFMPEG_PATH);
    if (ffmpegStaticPath) candidates.push(ffmpegStaticPath);
    candidates.push('ffmpeg');

    for (const candidate of candidates) {
        const resolved = resolveCandidateBinary(candidate);
        if (resolved) {
            cachedFfmpegInfo = {
                available: true,
                path: resolved,
                checkedAt: Date.now(),
            };
            return cachedFfmpegInfo;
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

function validateCustomInput(raw, { requireExists = false } = {}) {
    if (raw === undefined || raw === null || raw === '') {
        return { ok: true, value: '', absPath: '' };
    }
    if (typeof raw !== 'string') {
        return { ok: false, error: STREAM_URL_UNSUPPORTED_ERROR };
    }
    const str = raw.trim();
    if (!str) {
        return { ok: true, value: '', absPath: '' };
    }
    if (str.length > 500 || /[\0\r\n]/.test(str)) {
        return { ok: false, error: STREAM_URL_UNSUPPORTED_ERROR };
    }

    // Reject URLs, FFmpeg protocols (http://, https://, rtsp://, rtmp://, file://, tcp://, concat:, etc.),
    // Windows drive paths, and any absolute path.
    if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(str) || str.startsWith('/') || str.startsWith('\\')) {
        return { ok: false, error: STREAM_URL_UNSUPPORTED_ERROR };
    }

    const normalized = str.replace(/\\/g, '/').replace(/^\.\//, '');
    if (normalized.includes('..')) {
        return { ok: false, error: STREAM_URL_UNSUPPORTED_ERROR };
    }

    let absPath = '';
    let parentDir = '';

    if (normalized === DEFAULT_VIDEO_REL) {
        absPath = DEFAULT_VIDEO_ABS;
        parentDir = path.dirname(DEFAULT_VIDEO_ABS);
    } else if (normalized.startsWith('data/stream-videos/')) {
        const basename = normalized.slice('data/stream-videos/'.length);
        if (
            !basename
            || basename.includes('/')
            || basename.includes('\\')
            || basename.includes('..')
            || basename.startsWith('.')
            || basename !== path.basename(basename)
        ) {
            return { ok: false, error: STREAM_URL_UNSUPPORTED_ERROR };
        }
        const ext = path.extname(basename).toLowerCase();
        if (!ALLOWED_MEDIA_EXTS.has(ext)) {
            return { ok: false, error: STREAM_URL_UNSUPPORTED_ERROR };
        }
        absPath = path.resolve(STREAM_VIDEOS_DIR, basename);
        if (path.dirname(absPath) !== STREAM_VIDEOS_DIR) {
            return { ok: false, error: STREAM_URL_UNSUPPORTED_ERROR };
        }
        parentDir = STREAM_VIDEOS_DIR;
    } else {
        return { ok: false, error: STREAM_URL_UNSUPPORTED_ERROR };
    }

    let st = null;
    try {
        st = fs.lstatSync(absPath);
    } catch (err) {
        if (err && err.code === 'ENOENT') {
            if (requireExists) {
                return { ok: false, error: 'File video lokal tidak ditemukan.' };
            }
            return { ok: true, value: normalized, absPath };
        }
        return { ok: false, error: 'Gagal memeriksa file video lokal.' };
    }

    // Reject symlinks, directories, FIFOs, etc.
    if (!st.isFile()) {
        return { ok: false, error: 'Target video lokal tidak valid (symlink atau bukan file biasa).' };
    }

    try {
        const realFile = fs.realpathSync(absPath);
        const realParent = fs.realpathSync(parentDir);
        const rel = path.relative(realParent, realFile);
        if (!rel || rel === '..' || rel.startsWith(`..${path.sep}`) || path.isAbsolute(rel) || rel.includes(path.sep)) {
            return { ok: false, error: 'Target video lokal berada di luar direktori yang diizinkan.' };
        }
    } catch {
        return { ok: false, error: 'Gagal memverifikasi jalur file video lokal.' };
    }

    return { ok: true, value: normalized, absPath };
}

function sanitizeCustomInput(raw) {
    const checked = validateCustomInput(raw, { requireExists: false });
    return checked.ok ? checked.value : '';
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

function isStaticImageInput(input) {
    return /\.(png|jpe?g|webp|bmp)$/i.test(String(input || ''));
}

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

function buildFfmpegArgs(config) {
    const preset = PRESETS[config.preset] || PRESETS['ultra-light'];
    const { width, height, fps, bitrate, bitrateMax } = preset;
    const gop = String(Math.max(1, fps));
    const bufSize = `${Math.max(40, bitrate)}k`;

    if (config.customInput) {
        const checked = validateCustomInput(config.customInput, { requireExists: false });
        if (!checked.ok || !checked.absPath) {
            throw new Error(checked.error || STREAM_URL_UNSUPPORTED_ERROR);
        }
        const resolvedInput = checked.absPath;
        const inputFlags = ['-protocol_whitelist', 'file,pipe'];

        if (isStaticImageInput(resolvedInput)) {
            inputFlags.push('-re', '-loop', '1', '-framerate', String(fps));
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
    const normalized = raw.replace(/\\/g, '/').replace(/^\.\//, '');
    if (normalized === `data/stream-videos/${safeName}`) return true;
    try {
        const checked = validateCustomInput(raw, { requireExists: false });
        if (!checked.ok || !checked.absPath) return false;
        const expectedAbs = path.resolve(STREAM_VIDEOS_DIR, safeName);
        if (process.platform === 'win32') {
            return checked.absPath.toLowerCase() === expectedAbs.toLowerCase();
        }
        return checked.absPath === expectedAbs;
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
    if (!streamer || streamer.__bjcMultiDevicePatched) return streamer;
    streamer.__bjcMultiDevicePatched = true;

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
            const token = session.runToken;

            if (leftTarget) {
                this.addLog(accountIndex, 'Terputus / dipindahkan dari voice channel.');
                this.triggerReconnectIfNeeded(accountIndex, 'Disconnected from voice channel', token);
            } else if (streamDropped) {
                this.addLog(accountIndex, 'Sesi Go Live berhenti secara eksternal.');
                this.triggerReconnectIfNeeded(accountIndex, 'Go Live stream stopped externally', token);
            }
        };
        client.on('voiceStateUpdate', handler);
        this.voiceListeners.set(client, handler);
    }

    cleanupRuntime(session, { leaveVoice = false, forceImmediate = false } = {}) {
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
        if (session.ffmpegProc) {
            const proc = session.ffmpegProc;
            session.ffmpegProc = null;
            killChildProcess(proc, { forceImmediate });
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

        const safeOverrides = overrides && typeof overrides === 'object' ? { ...overrides } : {};
        if (Object.prototype.hasOwnProperty.call(safeOverrides, 'customInput') && safeOverrides.customInput !== undefined) {
            const check = validateCustomInput(safeOverrides.customInput, { requireExists: false });
            if (!check.ok) {
                throw new Error(check.error);
            }
            safeOverrides.customInput = check.value;
        }

        const session = this.getOrCreateSession(key);
        if (session.autoStartTimer) {
            clearTimeout(session.autoStartTimer);
            session.autoStartTimer = null;
        }

        const config = this.saveConfig(key, safeOverrides);

        if (config.customInput) {
            const fileCheck = validateCustomInput(config.customInput, { requireExists: true });
            if (!fileCheck.ok) {
                throw new Error(fileCheck.error);
            }
        }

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

            if (config.customInput) {
                const fileCheck = validateCustomInput(config.customInput, { requireExists: true });
                if (!fileCheck.ok) {
                    const err = new Error(fileCheck.error);
                    err.fatal = true;
                    throw err;
                }
            }

            const lib = await loadVideoStreamLib(logFn);
            if (!session.shouldRun || session.runToken !== runToken) return;

            const streamer = await this.getOrCreateStreamer(session.client, logFn);
            if (!session.shouldRun || session.runToken !== runToken) return;

            this.cleanupRuntime(session, { leaveVoice: false });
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

            const ffmpegArgs = buildFfmpegArgs(config);
            const proc = spawn(ffmpeg.path, ffmpegArgs, {
                stdio: ['ignore', 'pipe', 'pipe'],
                shell: false,
                windowsHide: true,
                env: buildMinimalFfmpegEnv(),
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
                this.triggerReconnectIfNeeded(accountIndex, cycleAbortReason || 'Stream berakhir tak terduga', runToken);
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
                this.addLog(accountIndex, 'Error fatal — auto-reconnect dihentikan.');
                alertManager.notifyStreamDrop(accountIndex, session.client, message);
                return;
            }
            this.triggerReconnectIfNeeded(accountIndex, message, runToken);
        }
    }

    triggerReconnectIfNeeded(accountIndex, reason, expectedRunToken = null) {
        const key = accountKey(accountIndex);
        const task = this.withAccountLock(key, () =>
            this._triggerReconnectUnlocked(key, reason, expectedRunToken)
        );
        task.catch(() => {});
        return task;
    }

    _triggerReconnectUnlocked(key, reason, expectedRunToken = null) {
        const session = this.getOrCreateSession(key);
        if (!session.shouldRun) return;
        if (expectedRunToken !== null && session.runToken !== expectedRunToken) return;

        // Invalidate the current runToken immediately so a resolving playStream() cannot double-trigger reconnect
        session.runToken += 1;

        const config = this.getConfig(key);
        this.flushElapsed(key);
        session.streamingSince = null;
        session.flushedAt = null;
        this.cleanupRuntime(session, { leaveVoice: true });
        alertManager.notifyStreamDrop(key, session.client, reason);

        if (!config.autoReconnect) {
            session.shouldRun = false;
            session.status = 'error';
            session.lastError = reason;
            this.addLog(key, `Auto-reconnect nonaktif. Stream dihentikan (${reason}).`);
            return;
        }

        if (session.reconnectTimer) return;

        session.reconnectCount += 1;
        session.status = 'reconnecting';
        session.lastError = reason;

        const delayMs = Math.min(30_000, 5_000 * Math.pow(2, Math.min(3, session.reconnectCount - 1)));
        this.addLog(
            key,
            `Auto-reconnect #${session.reconnectCount} dalam ${Math.round(delayMs / 1000)} dtk (${reason})...`
        );

        const token = session.runToken;
        session.reconnectTimer = setTimeout(() => {
            session.reconnectTimer = null;
            if (!session.shouldRun || session.runToken !== token) return;
            void this.runStreamCycle(key, token);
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
        const keys = Array.from(this.sessions.keys());
        const tasks = [];
        for (const key of keys) {
            const session = this.sessions.get(key);
            if (session) {
                if (forceImmediate) {
                    this._stopUnlocked(key, { silent: true, forceImmediate: true });
                } else {
                    // Invalidate token immediately so in-flight cycles/reconnects abort before lock acquires
                    session.runToken += 1;
                }
            }
            const task = this.withAccountLock(key, () =>
                this._stopUnlocked(key, { silent: true, forceImmediate })
            );
            task.catch(() => {});
            tasks.push(task);
        }
        store.flush();
        return Promise.all(tasks).then(() => {
            store.flush();
        });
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
    DEFAULT_VIDEO_REL,
    STREAM_VIDEOS_DIR,
    ALLOWED_MEDIA_EXTS,
    STREAM_URL_UNSUPPORTED_ERROR,
    resolveFfmpeg,
    validateCustomInput,
    buildFfmpegArgs,
    buildMinimalFfmpegEnv,
    normalizeAccountConfig,
    ensureNativeStreamingDeps,
    patchStreamerInstance,
    cleanupConflictingVoiceModules,
};
