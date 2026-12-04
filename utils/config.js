/**
 * utils/config.js — konfigurasi terpusat bunnyjellycat.
 *
 * Satu-satunya tempat yang membaca + memvalidasi + memberi default untuk
 * environment variable yang dipakai lintas modul. Modul lain seharusnya
 * memakai konstanta dari sini, bukan `process.env.X || default` sendiri
 * (default ganda pernah divergen: dashboard default PORT 3000 sementara
 * worker + workerClient default 2105).
 *
 * Catatan penting:
 * - File ini TIDAK memuat dotenv — `index.js:1` sudah memanggil
 *   `require('dotenv').config()` sebelum modul lain di-require.
 * - File ini TIDAK fail-closed (tidak throw bila secret kosong). Penegakan
 *   fail-closed untuk WORKER_SECRET ada di `worker/src/config.js` — config
 *   ini hanya memberi peringatan yang jelas lewat `validate()`.
 * - Jangan pernah me-log nilai secret dari sini; `validate()` hanya
 *   melaporkan ada/tidak, bukan nilainya.
 */

function parseIntEnv(name, fallback) {
    const raw = process.env[name];
    if (raw == null || String(raw).trim() === '') return fallback;
    const n = Number.parseInt(String(raw).trim(), 10);
    return Number.isFinite(n) ? n : fallback;
}

function parseBoolEnv(name, fallback = false) {
    const raw = process.env[name];
    if (raw == null || String(raw).trim() === '') return fallback;
    return /^(1|true|yes|on)$/i.test(String(raw).trim());
}

function parseListEnv(name) {
    return String(process.env[name] || '')
        .split(',')
        .map((x) => x.trim())
        .filter(Boolean);
}

function parseStringEnv(name, fallback = '') {
    const raw = process.env[name];
    if (raw == null || String(raw).trim() === '') return fallback;
    return String(raw).trim();
}

function parseTrustProxy(raw = process.env.TRUST_PROXY, fallback = false) {
    if (raw === undefined || raw === null) return fallback;
    if (typeof raw === 'boolean') return raw ? 1 : false;
    if (typeof raw === 'number') {
        if (!Number.isInteger(raw) || raw < 0) return fallback;
        return raw === 0 ? false : raw;
    }
    const trimmed = String(raw).trim();
    if (trimmed === '') return fallback;
    const lower = trimmed.toLowerCase();
    if (lower === 'false' || lower === '0' || lower === 'no' || lower === 'off') return false;
    if (lower === 'true' || lower === '1' || lower === 'yes' || lower === 'on') return 1;
    if (lower === 'loopback' || lower === 'linklocal' || lower === 'uniquelocal') return lower;
    if (/^\d+$/.test(trimmed)) return Number.parseInt(trimmed, 10);
    return trimmed;
}

function parseTrustProxyEnv(name = 'TRUST_PROXY', fallback = false) {
    return parseTrustProxy(process.env[name], fallback);
}

// ── Port ────────────────────────────────────────────────────────────────────
// SATU default untuk seluruh backend: 2105. Jangan tulis `|| 2105` / `|| 3000`
// di tempat lain — pakai `config.PORT`.
const PORT = parseIntEnv('PORT', 2105);

const LOCAL_WORKER_URL = (parseStringEnv('LOCAL_WORKER_URL') ||
    `http://127.0.0.1:${PORT}/worker-api`).replace(/\/$/, '');

const SLIM_MODE = !['0', 'false', 'no', 'off'].includes(
    String(process.env.SLIM_MODE == null ? '1' : process.env.SLIM_MODE).toLowerCase()
);
const LOW_MEMORY_MODE = SLIM_MODE || parseBoolEnv('LOW_MEMORY_MODE', true);

const config = {
    // Server / dashboard
    PORT,
    HOST: parseStringEnv('HOST', '0.0.0.0'),
    NODE_ENV: parseStringEnv('NODE_ENV', 'production'),
    TRUST_PROXY: parseTrustProxyEnv('TRUST_PROXY'),

    // Dashboard auth
    APP_USER: parseStringEnv('APP_USER', ''),
    APP_PASS: parseStringEnv('APP_PASS', ''),
    COOKIE_SECURE: parseBoolEnv('COOKIE_SECURE', false),

    // Bot accounts
    MAX_ACCOUNTS: parseIntEnv('MAX_ACCOUNTS', 10),
    PREFIX: parseStringEnv('PREFIX', '!'),
    OWNER_IDS: parseListEnv('OWNER_IDS').concat(
        parseStringEnv('OWNER_ID') ? [parseStringEnv('OWNER_ID')] : []
    ),

    // Worker (embedded)
    WORKER_SECRET: parseStringEnv('WORKER_SECRET', ''),
    WORKER_MODE: parseStringEnv('WORKER_MODE', 'embedded'),
    WORKER_URL: parseStringEnv('WORKER_URL', '').replace(/\/$/, ''),
    LOCAL_WORKER_URL,
    WORKER_PUBLIC_URL: parseStringEnv('WORKER_PUBLIC_URL', '').replace(/\/$/, ''),
    PUBLIC_URL: parseStringEnv('PUBLIC_URL', '').replace(/\/$/, ''),
    WORKER_ALLOW_PRIVATE_URLS: parseBoolEnv('WORKER_ALLOW_PRIVATE_URLS', false),
    MAX_CONCURRENT_JOBS: parseIntEnv('MAX_CONCURRENT_JOBS', 2),
    JOB_TIMEOUT_MS: parseIntEnv('JOB_TIMEOUT_MS', 900_000),
    CLEANUP_AFTER_MS: parseIntEnv('CLEANUP_AFTER_MS', 86_400_000),
    MAX_FILE_SIZE_MB: parseIntEnv('MAX_FILE_SIZE_MB', 500),

    // Lavalink / musik
    LAVALINK_REST: parseStringEnv('LAVALINK_REST', '').replace(/\/$/, ''),
    LAVALINK_WS: parseStringEnv('LAVALINK_WS', '').replace(/\/$/, ''),
    LAVALINK_PASSWORD: parseStringEnv('LAVALINK_PASSWORD', ''),
    CLIENT_NAME: parseStringEnv('CLIENT_NAME', 'bunnyjellycat'),
    MUSIC_MAX_QUEUE_SIZE: parseIntEnv('MUSIC_MAX_QUEUE_SIZE', 50),
    MUSIC_HISTORY_LIMIT: parseIntEnv('MUSIC_HISTORY_LIMIT', 5),

    // Integrasi eksternal
    WEBHOOK: parseStringEnv('WEBHOOK', ''),
    AI_API: parseStringEnv('AI_API', ''),
    AI_BASE_URL: parseStringEnv('AI_BASE_URL', ''),
    AI_MODEL: parseStringEnv('AI_MODEL', ''),
    HF_TOKEN: parseStringEnv('HF_TOKEN', ''),
    NEOXR_APIKEY: parseStringEnv('NEOXR_APIKEY', ''),

    // Dashboard public base (dipakai getDashboardPublicBase)
    DASHBOARD_PUBLIC_URL: parseStringEnv('DASHBOARD_PUBLIC_URL', '').replace(/\/$/, ''),
    APP_PUBLIC_URL: parseStringEnv('APP_PUBLIC_URL', '').replace(/\/$/, ''),
    SITE_PUBLIC_URL: parseStringEnv('SITE_PUBLIC_URL', '').replace(/\/$/, ''),
    DASHBOARD_ALLOWED_HOSTS: parseListEnv('DASHBOARD_ALLOWED_HOSTS'),

    // Backup
    BACKUP_DIR: parseStringEnv('BACKUP_DIR', 'backups'),
    BACKUP_SEND_LIMIT_MB: parseIntEnv('BACKUP_SEND_LIMIT_MB', 25),

    // Screenshot default
    SS_RENDER_DELAY: parseIntEnv('SS_RENDER_DELAY', 5000),
    SS_IMAGE_CACHE_TTL_MS: parseIntEnv('SS_IMAGE_CACHE_TTL_MS', 60000),

    // Resource mode
    SLIM_MODE,
    LOW_MEMORY_MODE,
};

/**
 * Validasi konfigurasi. Mengembalikan { errors, warnings } — TIDAK throw.
 * `errors` = kondisi yang akan membuat fitur utama gagal (tapi penegakan
 * fail-closed tetap tanggung jawab modul pemilik, mis. worker/src/config.js).
 * Panggil sekali saat startup (index.js) dan tampilkan hasilnya ke log.
 */
function validate(cfg = config) {
    const errors = [];
    const warnings = [];

    const hasToken = Boolean(parseStringEnv('TOKEN')) ||
        Array.from({ length: cfg.MAX_ACCOUNTS }, (_, i) => i + 1)
            .some((i) => Boolean(parseStringEnv(`TOKEN_${i}`)));
    if (!hasToken) {
        errors.push('TOKEN / TOKEN_1 tidak diset — bot tidak bisa login ke Discord.');
    }

    if (!cfg.WORKER_SECRET) {
        errors.push('WORKER_SECRET tidak diset — worker API tidak aman / command worker tidak jalan. Set nilai acak yang panjang di .env.');
    }

    if (!cfg.APP_USER) {
        warnings.push('APP_USER tidak diset — dashboard tidak bisa login.');
    }

    if (!cfg.APP_PASS) {
        warnings.push('APP_PASS tidak diset — dashboard tidak bisa login.');
    }

    if (!cfg.LAVALINK_REST || !cfg.LAVALINK_WS) {
        warnings.push('LAVALINK_REST / LAVALINK_WS tidak diset — fitur musik nonaktif.');
    }

    if (cfg.WORKER_ALLOW_PRIVATE_URLS) {
        warnings.push('WORKER_ALLOW_PRIVATE_URLS=true — URL guard SSRF dimatikan. Hanya untuk worker yang tidak terekspos publik.');
    }

    if (cfg.PORT < 1 || cfg.PORT > 65535) {
        errors.push(`PORT tidak valid: ${cfg.PORT} (harus 1–65535).`);
    }

    return { errors, warnings };
}

/**
 * Log hasil validate() sekali, dengan format yang mudah dibaca.
 * Dipanggil manual dari entry point — jangan auto-run saat require supaya
 * test / script sekali jalan tidak spam log.
 */
function logValidation() {
    const { errors, warnings } = validate();
    for (const w of warnings) console.warn(`[Config] ⚠️  ${w}`);
    for (const e of errors) console.error(`[Config] ❌ ${e}`);
    return { errors, warnings };
}

module.exports = {
    ...config,
    config,
    parseIntEnv,
    parseBoolEnv,
    parseListEnv,
    parseStringEnv,
    parseTrustProxy,
    parseTrustProxyEnv,
    validate,
    logValidation,
};
