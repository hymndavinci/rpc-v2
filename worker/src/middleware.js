/**
 * middleware.js — reusable middleware: auth, rate limit, body validators.
 */

const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const cfg       = require('./config');
const { assertPublicHttpUrl } = require('./urlGuard');

// ── Auth ──────────────────────────────────────────────────────────────────────

// Perbandingan secret timing-safe: hash kedua sisi dulu agar panjang selalu
// sama (pola yang sama dipakai login dashboard di dashboard/index.js).
function safeTimingSafeEqual(a, b) {
    const ha = crypto.createHash('sha256').update(String(a ?? '')).digest();
    const hb = crypto.createHash('sha256').update(String(b ?? '')).digest();
    return crypto.timingSafeEqual(ha, hb);
}

function requireAuth(req, res, next) {
    const key = req.headers['x-worker-key'];
    // Fail-closed: tanpa secret yang terkonfigurasi, tidak ada key yang diterima.
    if (!cfg.WORKER_SECRET || !key || !safeTimingSafeEqual(key, cfg.WORKER_SECRET)) {
        return res.status(401).json({ success: false, error: 'Unauthorized' });
    }
    next();
}

// ── Rate limiter (applies to all routes) ─────────────────────────────────────

const limiter = rateLimit({
    windowMs: cfg.RATE_LIMIT_WINDOW_MS,
    max:      cfg.RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders:   false,
    handler: (req, res) => res.status(429).json({ success: false, error: 'Too many requests' }),
});

// ── Body validator ────────────────────────────────────────────────────────────

async function requireUrl(req, res, next) {
    try {
        req.body.url = await assertPublicHttpUrl(req.body.url, 'url');
        next();
    } catch (err) {
        return res.status(400).json({ success: false, error: err.message });
    }
}

function requireOptionalUrl(field = 'url') {
    return async (req, res, next) => {
        if (!req.body || !req.body[field]) return next();
        try {
            req.body[field] = await assertPublicHttpUrl(req.body[field], field);
            next();
        } catch (err) {
            return res.status(400).json({ success: false, error: err.message });
        }
    };
}

module.exports = { requireAuth, limiter, requireUrl, requireOptionalUrl };
