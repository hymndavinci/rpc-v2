/**
 * fileAuth.js — autentikasi untuk /worker-api/files (item #11).
 *
 * Model akses file output worker (dulu: express.static publik tanpa auth):
 *
 *   1. x-worker-key  — header, perbandingan timing-safe. Dipakai antar-service.
 *   2. Signed URL    — query ?exp=<unix detik>&sig=<hmac-sha256 hex>. Dipakai bot
 *                      (downloadBuffer tanpa header) dan link yang dibagikan ke
 *                      Discord. Signature: HMAC-SHA256(WORKER_SECRET,
 *                      "<namaFile>.<exp>"). TTL default 6 jam (env
 *                      WORKER_FILE_URL_TTL_MS, maks 24 jam — file output sendiri
 *                      dihapus setelah CLEANUP_AFTER_MS, default 24 jam).
 *   3. Sesi dashboard — cookie auth_token. Ditangani guard dashboard
 *                      (dashboard/index.js), BUKAN di sini: mount.js mendaftarkan
 *                      serve static kedua SECARA TERTUNDA (setImmediate) agar
 *                      duduk SETELAH guard di middleware stack. Request yang
 *                      membawa cookie tapi tanpa key/signature diteruskan (next())
 *                      ke guard; guard yang memvalidasi sesi.
 *
 * Yang SENGAJA TIDAK dipakai: pengecualian loopback (127.0.0.1). Dashboard
 * berjalan di belakang tunnel (cloudflared/localtunnel/ngrok, lihat
 * dashboard/index.js) yang berjalan DI HOST YANG SAMA — request remote via
 * tunnel tiba di dashboard dengan remoteAddress 127.0.0.1, jadi "loopback"
 * tidak membedakan bot sendiri dari penyerang remote. Jangan tambahkan
 * pengecualian loopback tanpa memikirkan ulang ini.
 *
 * MASA TRANSISI: URL file lama (tanpa signature, dibagikan ke Discord sebelum
 * perubahan ini) TIDAK LAGI BISA DIAKSES tanpa login dashboard / x-worker-key.
 * Itu memang tujuan perbaikan ini (URL lama sudah tersebar = sudah tidak
 * rahasia). URL baru yang dihasilkan runner sudah bertanda tangan (lihat
 * signFileUrl) dan tetap bisa dibuka langsung sampai expiry.
 *
 * CATATAN: keamanan signature bergantung pada WORKER_SECRET yang kuat dan
 * tidak diketahui publik (item #4: hapus fallback hardcode di config.js).
 * Bila WORKER_SECRET kosong, penandatanganan dinonaktifkan (URL dikembalikan
 * apa adanya) dan verifikasi selalu gagal (fail-closed).
 */

const crypto = require('crypto');
const rateLimit = require('express-rate-limit');
const cfg = require('./config');

const SIGNED_URL_TTL_MS = Math.max(
    60_000,
    Math.min(Number(process.env.WORKER_FILE_URL_TTL_MS || 6 * 60 * 60 * 1000), 24 * 60 * 60 * 1000)
);

// Perbandingan string timing-safe: hash dulu agar panjang selalu sama
// (pola yang sama dipakai login dashboard di dashboard/index.js).
function safeEqual(a, b) {
    const ha = crypto.createHash('sha256').update(String(a ?? '')).digest();
    const hb = crypto.createHash('sha256').update(String(b ?? '')).digest();
    return crypto.timingSafeEqual(ha, hb);
}

function signatureFor(fileName, expSeconds) {
    return crypto
        .createHmac('sha256', String(cfg.WORKER_SECRET || ''))
        .update(`${fileName}.${expSeconds}`)
        .digest('hex');
}

// Tambah (atau perbarui) ?exp=&sig= pada URL file worker.
// Idempotent: memanggilnya pada URL yang sudah bertanda tangan hanya
// memperbarui expiry/signature. URL non-worker dikembalikan apa adanya.
function signFileUrl(fileUrl, ttlMs = SIGNED_URL_TTL_MS) {
    try {
        if (!cfg.WORKER_SECRET) return fileUrl;
        const u = new URL(fileUrl);
        const fileName = u.pathname.split('/').pop();
        if (!fileName) return fileUrl;
        const exp = Math.floor(Date.now() / 1000) + Math.floor(ttlMs / 1000);
        u.searchParams.set('exp', String(exp));
        u.searchParams.set('sig', signatureFor(fileName, exp));
        return u.toString();
    } catch {
        return fileUrl;
    }
}

// Validasi signature pada request file. Nama file diambil dari segmen
// terakhir pathname (bentuk encoded yang sama seperti saat signing).
function verifyFileSignature(req) {
    try {
        if (!cfg.WORKER_SECRET) return false;
        const fullPath = `${req.baseUrl || ''}${req.path || ''}`;
        const fileName = fullPath.split('/').pop();
        const exp = Number(req.query?.exp);
        const sig = String(req.query?.sig || '');
        if (!fileName || !Number.isFinite(exp) || !sig) return false;
        if (exp * 1000 < Date.now()) return false; // kedaluwarsa
        if (!/^[0-9a-f]{64}$/i.test(sig)) return false;
        return safeEqual(sig.toLowerCase(), signatureFor(fileName, exp));
    } catch {
        return false;
    }
}

function isValidWorkerKey(req) {
    if (!cfg.WORKER_SECRET) return false;
    const key = req.headers?.['x-worker-key'];
    if (!key) return false;
    return safeEqual(key, cfg.WORKER_SECRET);
}

// Rate limiter khusus route files (terpisah dari limiter /worker-api utama
// agar download file tidak menghabiskan budget job API, dan sebaliknya).
const filesLimiter = rateLimit({
    windowMs: cfg.RATE_LIMIT_WINDOW_MS,
    max: cfg.RATE_LIMIT_MAX,
    standardHeaders: true,
    legacyHeaders: false,
    handler: (req, res) => res.status(429).json({ success: false, error: 'Too many requests' }),
});

// Middleware pra-guard untuk /worker-api/files. Menerima request bila membawa
// x-worker-key valid ATAU signed URL valid, lalu menyerahkan ke handler `serve`
// (express.static). Request yang membawa cookie auth_token diteruskan dengan
// next() agar guard dashboard memvalidasi sesinya (handler static kedua yang
// terdaftar setelah guard yang akan melayaninya). Selain itu: 401.
function requireFileAccess(serve) {
    return (req, res, next) => {
        if (isValidWorkerKey(req) || verifyFileSignature(req)) {
            return serve(req, res, () => {
                if (!res.headersSent) res.status(404).json({ success: false, error: 'File not found' });
            });
        }
        if (req.cookies && req.cookies.auth_token) return next();
        return res.status(401).json({ success: false, error: 'Unauthorized' });
    };
}

module.exports = {
    SIGNED_URL_TTL_MS,
    signFileUrl,
    verifyFileSignature,
    isValidWorkerKey,
    filesLimiter,
    requireFileAccess,
};
