/**
 * dashboard/middleware/csrf.js — proteksi CSRF double-submit cookie (#22a).
 *
 * Kontrak dengan frontend (web/src/api/client.ts) — JANGAN diubah sepihak:
 * - Cookie bernama `csrf-token`, BISA dibaca JavaScript (httpOnly: false)
 *   karena frontend membacanya dari document.cookie.
 * - Frontend mengirim nilainya kembali di header `x-csrf-token` pada
 *   setiap request mutasi (POST/PUT/PATCH/DELETE).
 * - Middleware ini memvalidasi cookie == header (perbandingan timing-safe).
 *
 * Token dibuat per sesi browser dari crypto.randomBytes; tidak ada state
 * server yang perlu disimpan (double-submit). Token di-rotate saat login
 * dan dihapus saat logout (lihat dashboard/index.js).
 *
 * Pengecualian:
 * - Metode aman (GET/HEAD/OPTIONS) tidak divalidasi — tapi cookie tetap
 *   diterbitkan bila belum ada, supaya halaman login sudah punya token
 *   sebelum POST pertama.
 * - POST /api/login dikecualikan: login CSRF berisiko rendah untuk
 *   dashboard satu operator, dan pengecualian ini menghindari ayam-telur
 *   bila cookie belum ada (mis. cookie diblokir/di-clear).
 * - /worker-api/* dikecualikan: worker memakai auth header x-worker-key,
 *   bukan cookie — CSRF berbasis browser tidak berlaku, dan
 *   utils/workerClient.js tidak mengirim token CSRF.
 */

const crypto = require('crypto');

const CSRF_COOKIE = 'csrf-token';
const CSRF_HEADER = 'x-csrf-token';
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

function isSecureRequest(req) {
    return Boolean(
        req.secure ||
        req.protocol === 'https' ||
        process.env.COOKIE_SECURE === 'true'
    );
}

function csrfCookieOptions(req) {
    return {
        // httpOnly: false — disengaja, frontend membaca cookie ini.
        httpOnly: false,
        sameSite: 'strict',
        secure: isSecureRequest(req),
        path: '/',
    };
}

function newCsrfToken() {
    return crypto.randomBytes(32).toString('hex');
}

function sha256Buffer(value) {
    return crypto.createHash('sha256').update(String(value ?? '')).digest();
}

function tokensEqual(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
    return crypto.timingSafeEqual(sha256Buffer(a), sha256Buffer(b));
}

/** Terbitkan token CSRF baru ke response (dipakai saat login / rotate). */
function issueCsrfToken(req, res) {
    const token = newCsrfToken();
    res.cookie(CSRF_COOKIE, token, csrfCookieOptions(req));
    return token;
}

/** Hapus cookie CSRF (dipakai saat logout). */
function clearCsrfToken(req, res) {
    res.clearCookie(CSRF_COOKIE, csrfCookieOptions(req));
}

function csrfProtection(req, res, next) {
    const cookieToken = req.cookies ? req.cookies[CSRF_COOKIE] : undefined;

    if (SAFE_METHODS.has(req.method)) {
        // Pastikan browser punya token sebelum mutasi pertama,
        // namun jangan pernah set cookie pada asset statis / uploads.
        if (
            !cookieToken &&
            !req.path.startsWith('/assets/') &&
            !req.path.startsWith('/uploads/')
        ) {
            issueCsrfToken(req, res);
        }
        return next();
    }

    // Pengecualian: login (lihat header file) dan worker API (x-worker-key).
    if (
        req.path === '/api/login' ||
        req.path === '/worker-api' ||
        req.path.startsWith('/worker-api/')
    ) return next();

    const headerToken = req.headers[CSRF_HEADER];
    if (!tokensEqual(cookieToken, headerToken)) {
        return res.status(403).json({
            success: false,
            error: 'Invalid CSRF token. Reload the page and try again.',
        });
    }
    return next();
}

module.exports = {
    csrfProtection,
    issueCsrfToken,
    clearCsrfToken,
    CSRF_COOKIE,
    CSRF_HEADER,
};
