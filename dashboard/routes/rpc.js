// Dipindah verbatim dari dashboard/commands.routes.js (#26b).
const fs = require('fs');
const path = require('path');
const { getRequestAccountIndex } = require('./commands-shared');

const FORBIDDEN_KEYS = new Set(['__proto__', 'constructor', 'prototype']);
const ALLOWED_RPC_TYPES = new Set(['PLAYING', 'STREAMING', 'LISTENING', 'WATCHING', 'COMPETING', 'CUSTOM']);
const ALLOWED_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp']);
const FORMAT_TO_EXT = {
    jpeg: '.jpg',
    png: '.png',
    gif: '.gif',
    webp: '.webp',
};

let _sharp = null;
function getSharp() {
    if (!_sharp) _sharp = require('sharp');
    return _sharp;
}

function safeUnlink(filePath) {
    if (!filePath) return;
    try {
        fs.rmSync(filePath, { force: true, maxRetries: 3, retryDelay: 50 });
    } catch { /* ignore cleanup error */ }
}

async function validateAndSanitizeRpcImage(uploadedFile, uploadDir) {
    const sharp = getSharp();
    const inputPath = uploadedFile.path;
    const inputBuffer = await fs.promises.readFile(inputPath);
    const meta = await sharp(inputBuffer, { animated: true }).metadata();
    const format = String(meta?.format || '').toLowerCase();
    const targetExt = FORMAT_TO_EXT[format];
    if (!targetExt || !meta?.width || !meta?.height) {
        throw new Error('Invalid or unsupported image file');
    }

    const baseName = path.basename(uploadedFile.filename, path.extname(uploadedFile.filename));
    const finalFilename = `${baseName}${targetExt}`;
    const finalPath = path.join(uploadDir, finalFilename);
    const tmpPath = path.join(uploadDir, `${finalFilename}.tmp-${process.pid}-${Date.now()}`);
    const isAnimated = Boolean(meta.pages && meta.pages > 1);

    try {
        if (format === 'gif') {
            if (sharp.format?.gif?.output?.file) {
                await sharp(inputBuffer, { animated: true }).gif().toFile(tmpPath);
                await fs.promises.rename(tmpPath, finalPath);
                if (finalPath !== inputPath) safeUnlink(inputPath);
            } else {
                // Verify real pixel decoding when libvips lacks GIF write support.
                await sharp(inputBuffer).stats();
                if (finalPath !== inputPath) {
                    await fs.promises.rename(inputPath, finalPath);
                }
            }
        } else if (format === 'jpeg') {
            await sharp(inputBuffer).rotate().jpeg({ quality: 90 }).toFile(tmpPath);
            await fs.promises.rename(tmpPath, finalPath);
            if (finalPath !== inputPath) safeUnlink(inputPath);
        } else if (format === 'png') {
            await sharp(inputBuffer).rotate().png().toFile(tmpPath);
            await fs.promises.rename(tmpPath, finalPath);
            if (finalPath !== inputPath) safeUnlink(inputPath);
        } else if (format === 'webp') {
            let pipeline = sharp(inputBuffer, { animated: isAnimated });
            if (!isAnimated) pipeline = pipeline.rotate();
            await pipeline.webp({ quality: 90 }).toFile(tmpPath);
            await fs.promises.rename(tmpPath, finalPath);
            if (finalPath !== inputPath) safeUnlink(inputPath);
        }
        return { filename: finalFilename, path: finalPath };
    } catch (err) {
        safeUnlink(tmpPath);
        throw err;
    }
}

module.exports = (app, ctx = {}) => {
    const { rpcUpload, RPC_UPLOAD_DIR } = ctx;

    // Rewrite URL gambar upload-an lama (host mati / beda port) ke host publik sekarang.
    // File fisiknya tetap sama (/uploads/rpc/<nama>), cukup ganti base URL-nya.
    function rewriteRpcImageUrls(target, publicBase) {
        for (const key of ['largeImage', 'smallImage']) {
            const val = String(target?.[key] || '');
            const m = val.match(/^https?:\/\/[^\/]+(\/uploads\/rpc\/[^\s?#]+)/i);
            if (m && !val.startsWith(publicBase)) {
                target[key] = `${publicBase}${m[1]}`;
            }
        }
        return target;
    }
    
    // RPC API
    app.get('/api/rpc', (req, res) => {
        const rpcManager = require('../../commands/rpcManager');
        const accountIndex = getRequestAccountIndex(req);
        const data = rpcManager.loadData(accountIndex);
        // Tampilkan URL dengan host sekarang supaya tinggal Save untuk persist.
        rewriteRpcImageUrls(data, getDashboardPublicBase(req));
        res.json(data);
    });
    
    // RPC Presets API
    app.get('/api/rpc/presets', (req, res) => {
        const rpcManager = require('../../commands/rpcManager');
        res.json(rpcManager.loadPresets());
    });
    
    app.post('/api/rpc/presets', (req, res) => {
        const rpcManager = require('../../commands/rpcManager');
        const { key, name, applicationId, image } = req.body;
        if (typeof key !== 'string' || typeof name !== 'string' || typeof applicationId !== 'string' || !key.trim() || !name.trim() || !applicationId.trim()) {
            return res.status(400).json({ success: false, error: 'key, name, and applicationId must be non-empty strings' });
        }
        if (image !== undefined && typeof image !== 'string') {
            return res.status(400).json({ success: false, error: 'image must be a string' });
        }
        // Sanitize key
        const sanitizedKey = key.toLowerCase().replace(/[^a-z0-9_-]/g, '');
        if (!sanitizedKey || FORBIDDEN_KEYS.has(sanitizedKey)) {
            return res.status(400).json({ success: false, error: 'Invalid key' });
        }
        const preset = rpcManager.addPreset(sanitizedKey, { name, applicationId, image: image || '' });
        res.json({ success: true, preset });
    });
    
    app.delete('/api/rpc/presets', (req, res) => {
        const rpcManager = require('../../commands/rpcManager');
        const { key } = req.body;
        if (typeof key !== 'string' || !key || FORBIDDEN_KEYS.has(key)) {
            return res.status(400).json({ success: false, error: 'Valid key is required' });
        }
        const deleted = rpcManager.deletePreset(key);
        if (!deleted) {
            return res.status(404).json({ success: false, error: 'Preset not found' });
        }
        res.json({ success: true });
    });
    
    function getDashboardPublicBase(req) {
        const envBase = process.env.DASHBOARD_PUBLIC_URL || process.env.APP_PUBLIC_URL || process.env.SITE_PUBLIC_URL;
        if (envBase) return envBase.replace(/\/$/, '');
    
        // Protokol hanya http/https (nilai lain dari header dibuang).
        const protoRaw = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim().toLowerCase();
        const protocol = protoRaw === 'https' ? 'https' : 'http';
    
        // x-forwarded-host TIDAK dipercaya mentah (L7: header ini bisa
        // meracuni URL gambar RPC). Hanya dipakai bila ada di allowlist
        // DASHBOARD_ALLOWED_HOSTS; selain itu pakai Host header aktual.
        // Bila dashboard di belakang tunnel dan URL RPC harus memakai host
        // publik, isi DASHBOARD_ALLOWED_HOSTS di .env (atau set
        // DASHBOARD_PUBLIC_URL di atas — itu didahulukan).
        const actualHost = req.get('host') || '';
        const forwarded = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim();
        const allowedHosts = String(process.env.DASHBOARD_ALLOWED_HOSTS || '')
            .split(',').map((s) => s.trim().toLowerCase()).filter(Boolean);
        const hostLooksValid = (h) => /^[a-z0-9._-]+(:\d{1,5})?$/i.test(h) && !h.startsWith('.') && !h.endsWith('.');
        let host = actualHost;
        if (forwarded && hostLooksValid(forwarded) && allowedHosts.includes(forwarded.toLowerCase())) {
            host = forwarded;
        }
        return `${protocol}://${host}`.replace(/\/$/, '');
    }
    
    // List uploaded RPC images (newest first)
    app.get('/api/rpc/images', (req, res) => {
        try {
            if (!RPC_UPLOAD_DIR || !fs.existsSync(RPC_UPLOAD_DIR)) {
                return res.json({ success: true, images: [] });
            }
            const entries = fs.readdirSync(RPC_UPLOAD_DIR);
            const images = [];
            for (const filename of entries) {
                const ext = path.extname(filename).toLowerCase();
                if (!ALLOWED_IMAGE_EXTS.has(ext)) continue;
                const fullPath = path.join(RPC_UPLOAD_DIR, filename);
                let stat;
                try {
                    stat = fs.lstatSync(fullPath);
                } catch {
                    continue;
                }
                if (!stat.isFile()) continue;
                images.push({
                    filename,
                    url: `/uploads/rpc/${encodeURIComponent(filename)}`,
                    size: stat.size,
                    uploadedAt: stat.mtime.toISOString(),
                    _mtimeMs: stat.mtimeMs,
                });
            }
            images.sort((a, b) => b._mtimeMs - a._mtimeMs);
            res.json({
                success: true,
                images: images.map(({ _mtimeMs, ...img }) => img),
            });
        } catch (err) {
            console.error('[RPC Images] list failed:', err.message);
            res.json({ success: true, images: [] });
        }
    });

    // Upload RPC image (large or small)
    app.post('/api/rpc/upload-image', (req, res) => {
        rpcUpload.single('image')(req, res, async (err) => {
            if (err) {
                console.error('[RPC Upload] failed:', err.message);
                return res.status(400).json({ success: false, message: err.message });
            }

            if (!req.file) {
                console.error('[RPC Upload] failed: no file uploaded');
                return res.status(400).json({ success: false, message: 'No file uploaded' });
            }

            const targetDir = RPC_UPLOAD_DIR || path.dirname(req.file.path);
            let sanitized;
            try {
                sanitized = await validateAndSanitizeRpcImage(req.file, targetDir);
            } catch (sanitizeErr) {
                safeUnlink(req.file.path);
                console.error('[RPC Upload] invalid image rejected:', sanitizeErr.message);
                return res.status(400).json({
                    success: false,
                    message: 'Invalid image file. Only valid JPEG, PNG, GIF, or WebP images are allowed.',
                });
            }

            const publicBase = getDashboardPublicBase(req);
            const url = `${publicBase}/uploads/rpc/${sanitized.filename}`;
            console.log(`[RPC Upload] saved ${sanitized.filename} -> ${url}`);
            res.json({ success: true, url, filename: sanitized.filename });
        });
    });
    
    app.delete('/api/rpc/delete-image', (req, res) => {
        const { filename } = req.body;
        if (
            typeof filename !== 'string' ||
            !filename ||
            filename === '.' ||
            filename === '..' ||
            filename.includes('..') ||
            filename.includes('/') ||
            filename.includes('\\') ||
            filename.includes('\0') ||
            filename !== path.basename(filename)
        ) {
            return res.status(400).json({ success: false, message: 'Invalid filename' });
        }
        const filePath = path.join(RPC_UPLOAD_DIR, filename);
        let stat;
        try {
            stat = fs.lstatSync(filePath);
        } catch {
            return res.status(404).json({ success: false, message: 'File not found' });
        }
        if (!stat.isFile()) {
            return res.status(400).json({ success: false, message: 'Invalid filename' });
        }
        try {
            fs.unlinkSync(filePath);
            console.log(`[RPC Upload] deleted ${filename}`);
            res.json({ success: true });
        } catch (err) {
            console.error('[RPC Upload] delete failed:', err.message);
            res.status(500).json({ success: false, message: 'Failed to delete file' });
        }
    });
    
    app.post('/api/rpc', async (req, res) => {
        try {
            const rpcManager = require('../../commands/rpcManager');
            const accountIndex = getRequestAccountIndex(req);
            const data = req.body;
            if (!data || typeof data !== 'object' || Array.isArray(data)) {
                return res.status(400).json({ success: false, message: 'Invalid RPC payload' });
            }
            if (data.type !== undefined) {
                if (typeof data.type !== 'string' || !ALLOWED_RPC_TYPES.has(data.type.toUpperCase())) {
                    return res.status(400).json({ success: false, message: 'Invalid RPC type' });
                }
                data.type = data.type.toUpperCase();
            } else {
                const existing = rpcManager.loadData(accountIndex);
                data.type = existing.type || 'PLAYING';
            }
            // Persist URL gambar dengan host publik sekarang (ganti host lama yang mati).
            rewriteRpcImageUrls(data, getDashboardPublicBase(req));
            rpcManager.saveData(data, accountIndex);
            await rpcManager.setPresence(req.client, data, accountIndex);
            res.json({ success: true });
        } catch (err) {
            console.error('[RPC Save] failed:', err.message);
            res.status(500).json({ success: false, message: err.message });
        }
    });
};
