'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const multer = require('multer');
const {
    manager,
    DEFAULT_VIDEO_REL,
    STREAM_VIDEOS_DIR,
    ALLOWED_MEDIA_EXTS,
    STREAM_URL_UNSUPPORTED_ERROR,
    validateCustomInput,
} = require('../streaming/manager');

const PROJECT_ROOT = path.join(__dirname, '..');
const DEFAULT_VIDEO_ABS = path.join(PROJECT_ROOT, DEFAULT_VIDEO_REL);
const MAX_UPLOAD_MB = Math.max(5, Math.min(250, Number(process.env.STREAM_UPLOAD_MAX_MB || 100) || 100));

function sanitizeUploadBase(originalName) {
    const ext = path.extname(String(originalName || '')).toLowerCase();
    const rawBase = path.basename(String(originalName || 'video'), ext)
        .replace(/[^a-zA-Z0-9_-]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 48) || 'video';
    const suffix = crypto.randomBytes(3).toString('hex');
    return `${rawBase}-${suffix}${ext}`;
}

function createVideoUploader() {
    const storage = multer.diskStorage({
        destination(_req, _file, cb) {
            try {
                fs.mkdirSync(STREAM_VIDEOS_DIR, { recursive: true });
                cb(null, STREAM_VIDEOS_DIR);
            } catch (err) {
                cb(err);
            }
        },
        filename(_req, file, cb) {
            cb(null, sanitizeUploadBase(file.originalname));
        },
    });

    return multer({
        storage,
        limits: { fileSize: MAX_UPLOAD_MB * 1024 * 1024 },
        fileFilter(_req, file, cb) {
            const ext = path.extname(String(file.originalname || '')).toLowerCase();
            if (ALLOWED_MEDIA_EXTS.has(ext)) cb(null, true);
            else cb(new Error(`Format tidak didukung (${ext || 'unknown'}). Gunakan MP4, WebM, MKV, MOV, GIF, PNG, JPG, atau WEBP.`));
        },
    });
}

function listStreamVideos() {
    const items = [];
    try {
        if (fs.existsSync(DEFAULT_VIDEO_ABS)) {
            const st = fs.lstatSync(DEFAULT_VIDEO_ABS);
            if (st.isFile()) {
                items.push({
                    filename: 'stream-default.mp4',
                    name: 'Default Video (stream-default.mp4)',
                    path: DEFAULT_VIDEO_REL,
                    size: st.size,
                    uploadedAt: st.mtime.toISOString(),
                    isDefault: true,
                });
            }
        }
    } catch {}

    try {
        if (fs.existsSync(STREAM_VIDEOS_DIR)) {
            const uploaded = fs.readdirSync(STREAM_VIDEOS_DIR)
                .map((filename) => {
                    const ext = path.extname(filename).toLowerCase();
                    if (!ALLOWED_MEDIA_EXTS.has(ext)) return null;
                    const abs = path.join(STREAM_VIDEOS_DIR, filename);
                    try {
                        const st = fs.lstatSync(abs);
                        if (!st.isFile()) return null;
                        return {
                            filename,
                            name: filename,
                            path: `data/stream-videos/${filename}`,
                            size: st.size,
                            uploadedAt: st.mtime.toISOString(),
                            mtimeMs: st.mtimeMs,
                            isDefault: false,
                        };
                    } catch {
                        return null;
                    }
                })
                .filter(Boolean)
                .sort((a, b) => b.mtimeMs - a.mtimeMs)
                .map(({ mtimeMs: _mtime, ...rest }) => rest);
            items.push(...uploaded);
        }
    } catch {}

    return items;
}

const CONFIG_FIELDS = [
    'guildId',
    'channelId',
    'preset',
    'streamType',
    'color',
    'customInput',
    'autoReconnect',
    'autoStart',
];

function getAccountNumber(req) {
    const idx = Number(req?.accountIndex);
    return (Number.isInteger(idx) && idx >= 0 ? idx : 0) + 1;
}

function hasActiveClient(req) {
    return Boolean(req.client && req.client.user);
}

function waitingResponse(res) {
    return res.status(503).json({ success: false, error: 'Waiting for accounts to load...' });
}

function pickConfigPatch(body) {
    const src = body && typeof body === 'object' ? body : {};
    const patch = {};
    for (const field of CONFIG_FIELDS) {
        if (Object.prototype.hasOwnProperty.call(src, field) && src[field] !== undefined) {
            patch[field] = src[field];
        }
    }
    return patch;
}

module.exports = (app, _ctx = {}) => {
    // --- STREAM BADGE ROUTES ---

    app.get('/api/stream/status', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const accNum = getAccountNumber(req);
        res.json({ success: true, ...manager.getStatus(accNum, req.client) });
    });

    app.get('/api/stream/guilds', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const cache = req.client.guilds?.cache;
        const guilds = Array.from(cache ? cache.values() : [])
            .map((g) => ({
                id: g.id,
                name: g.name || '',
                iconUrl: typeof g.iconURL === 'function' ? (g.iconURL({ dynamic: true, size: 64 }) || null) : null,
            }))
            .sort((a, b) => a.name.localeCompare(b.name));
        res.json({ success: true, guilds });
    });

    app.get('/api/stream/channels/:guildId', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const guildId = String(req.params.guildId || '');
        const guild = req.client.guilds?.cache?.get(guildId);
        if (!guild) {
            return res.status(404).json({ success: false, error: 'Guild not found' });
        }

        const cache = guild.channels?.cache;
        const channels = Array.from(cache ? cache.values() : [])
            .filter((c) => c && c.type === 'GUILD_VOICE')
            .sort((a, b) => {
                const posA = Number(a.position ?? a.rawPosition ?? 0);
                const posB = Number(b.position ?? b.rawPosition ?? 0);
                return (posA - posB) || String(a.name || '').localeCompare(String(b.name || ''));
            })
            .map((c) => ({
                id: c.id,
                name: c.name,
                type: c.type,
            }));

        res.json({ success: true, channels });
    });

    app.post('/api/stream/config', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const accNum = getAccountNumber(req);
        const patch = pickConfigPatch(req.body);
        if (Object.prototype.hasOwnProperty.call(patch, 'customInput')) {
            const check = validateCustomInput(patch.customInput, { requireExists: false });
            if (!check.ok) {
                return res.status(400).json({ success: false, error: STREAM_URL_UNSUPPORTED_ERROR });
            }
            patch.customInput = check.value;
        }
        manager.saveConfig(accNum, patch);
        res.json({ success: true, ...manager.getStatus(accNum, req.client) });
    });

    app.post('/api/stream/start', async (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const accNum = getAccountNumber(req);
        const overrides = pickConfigPatch(req.body);
        if (Object.prototype.hasOwnProperty.call(overrides, 'customInput')) {
            const check = validateCustomInput(overrides.customInput, { requireExists: false });
            if (!check.ok) {
                return res.status(400).json({ success: false, error: STREAM_URL_UNSUPPORTED_ERROR });
            }
            overrides.customInput = check.value;
        }
        try {
            const status = await manager.start(req.client, accNum, overrides);
            res.json({ success: true, ...status });
        } catch (err) {
            res.status(400).json({ success: false, error: err && err.message ? err.message : String(err) });
        }
    });

    app.post('/api/stream/stop', async (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const accNum = getAccountNumber(req);
        const status = await manager.stop(accNum);
        res.json({ success: true, ...status });
    });

    app.post('/api/stream/clear-logs', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const accNum = getAccountNumber(req);
        manager.clearLogs(accNum);
        res.json({ success: true });
    });

    app.post('/api/stream/reset-stats', (req, res) => {
        if (!hasActiveClient(req)) return waitingResponse(res);
        const accNum = getAccountNumber(req);
        manager.resetStats(accNum);
        res.json({ success: true, ...manager.getStatus(accNum, req.client) });
    });

    const videoUpload = createVideoUploader();

    app.get('/api/stream/videos', (req, res) => {
        res.json({
            success: true,
            maxUploadMb: MAX_UPLOAD_MB,
            videos: listStreamVideos(),
        });
    });

    app.post('/api/stream/upload-video', (req, res) => {
        videoUpload.single('video')(req, res, (err) => {
            if (err) {
                const msg = err.code === 'LIMIT_FILE_SIZE'
                    ? `Ukuran file melebihi batas ${MAX_UPLOAD_MB} MB.`
                    : (err.message || 'Gagal mengunggah video.');
                return res.status(400).json({ success: false, error: msg });
            }
            if (!req.file) {
                return res.status(400).json({ success: false, error: 'Tidak ada file video yang dikirim.' });
            }
            const relPath = `data/stream-videos/${req.file.filename}`;
            res.json({
                success: true,
                video: {
                    filename: req.file.filename,
                    name: req.file.filename,
                    path: relPath,
                    size: req.file.size,
                    uploadedAt: new Date().toISOString(),
                    isDefault: false,
                },
                videos: listStreamVideos(),
            });
        });
    });

    app.delete('/api/stream/videos/:filename', (req, res) => {
        const raw = String(req.params.filename || '').trim();
        if (!raw || raw.includes('..') || raw.includes('/') || raw.includes('\\') || raw === '.') {
            return res.status(400).json({ success: false, error: 'Nama file tidak valid.' });
        }
        const safeName = path.basename(raw);
        if (safeName === 'stream-default.mp4') {
            return res.status(400).json({ success: false, error: 'Video default tidak dapat dihapus.' });
        }
        const target = path.join(STREAM_VIDEOS_DIR, safeName);
        let st;
        try {
            st = fs.lstatSync(target);
        } catch (err) {
            if (err && err.code === 'ENOENT') {
                return res.status(404).json({ success: false, error: 'File video tidak ditemukan.' });
            }
            return res.status(500).json({ success: false, error: 'Gagal memeriksa file video.' });
        }
        if (!st.isFile()) {
            return res.status(400).json({ success: false, error: 'Target bukan file video yang valid.' });
        }
        if (typeof manager.isVideoInUse === 'function' && manager.isVideoInUse(safeName)) {
            return res.status(409).json({
                success: false,
                error: 'Video sedang digunakan oleh sesi stream aktif. Hentikan stream terlebih dahulu.',
            });
        }
        try {
            fs.unlinkSync(target);
            if (typeof manager.clearVideoReference === 'function') {
                manager.clearVideoReference(safeName);
            }
            res.json({ success: true, videos: listStreamVideos() });
        } catch (_err) {
            res.status(500).json({ success: false, error: 'Gagal menghapus file video.' });
        }
    });
};
