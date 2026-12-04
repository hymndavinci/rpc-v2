const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');
const helmet = require('helmet');
const compression = require('compression');
const config = require('../utils/config');
const { csrfProtection, issueCsrfToken, clearCsrfToken } = require('./middleware/csrf');

const SPA_SHELL_PATH = path.join(__dirname, '..', 'web', 'dist', 'index.html');

function localParseTrustProxy(raw = process.env.TRUST_PROXY) {
    if (raw === undefined || raw === null || raw === '') return false;
    const trimmed = String(raw).trim();
    if (!trimmed) return false;
    const val = trimmed.toLowerCase();
    if (val === 'false' || val === '0' || val === 'no' || val === 'off') return false;
    if (val === 'true' || val === '1' || val === 'yes' || val === 'on') return 1;
    if (val === 'loopback' || val === 'linklocal' || val === 'uniquelocal') return val;
    if (/^\d+$/.test(val)) return Number(val);
    return trimmed;
}

function parseTrustProxy(raw = process.env.TRUST_PROXY) {
    if (typeof config.parseTrustProxy === 'function') {
        return config.parseTrustProxy(raw);
    }
    return localParseTrustProxy(raw);
}

function isPublicRpcUploadPath(rawPath) {
    if (typeof rawPath !== 'string') return false;
    let decoded;
    try {
        decoded = decodeURIComponent(rawPath);
    } catch {
        return false;
    }
    if (decoded.includes('\0') || decoded.includes('\\')) return false;
    const normalized = path.posix.normalize(decoded);
    return normalized.startsWith('/uploads/rpc/') && normalized.length > '/uploads/rpc/'.length;
}

function isSecureRequest(req) {
    return Boolean(
        req.secure ||
        req.protocol === 'https' ||
        process.env.COOKIE_SECURE === 'true'
    );
}

function sessionCookieOptions(req, maxAge = 24 * 60 * 60 * 1000) {
    return { httpOnly: true, sameSite: 'strict', secure: isSecureRequest(req), maxAge, path: '/' };
}

function clearSessionCookieOptions(req) {
    return { httpOnly: true, sameSite: 'strict', secure: isSecureRequest(req), path: '/' };
}

function accountCookieOptions(req, maxAge = 24 * 60 * 60 * 1000) {
    return { httpOnly: false, sameSite: 'strict', secure: isSecureRequest(req), maxAge, path: '/' };
}

function sha256Buffer(value) {
    return crypto.createHash('sha256').update(String(value ?? '')).digest();
}

function safeTimingSafeEqual(a, b) {
    return crypto.timingSafeEqual(sha256Buffer(a), sha256Buffer(b));
}

function wantsJson(req) {
    const accept = req.headers.accept || '';
    return req.path.startsWith('/api') || req.path.startsWith('/worker-api/') || req.path === '/worker-api' || accept.includes('application/json');
}

function getAvailableAccounts(clients) {
    return clients
        .map((client, index) => {
            if (!client) return null;
            const username = client.user?.username || client.user?.tag || `Account ${index + 1}`;
            return {
                index,
                number: index + 1,
                username,
                ready: Boolean(client.user),
                isMain: index === 0,
                avatarUrl: client.user?.displayAvatarURL?.({ dynamic: true, size: 64 }) || null,
                status: client.user?.presence?.status || client.presence?.status || (client.user ? 'online' : 'offline'),
            };
        })
        .filter(Boolean);
}

function getFirstAvailableClientIndex(clients) {
    const readyIndex = clients.findIndex((c) => Boolean(c && c.user));
    if (readyIndex >= 0) return readyIndex;
    const index = clients.findIndex(Boolean);
    return index >= 0 ? index : 0;
}

function normalizeClientIndex(rawValue, clients) {
    const raw = Number.parseInt(rawValue ?? '0', 10);
    if (Number.isInteger(raw) && raw >= 0 && raw < clients.length && clients[raw]) return raw;
    return getFirstAvailableClientIndex(clients);
}

function getActiveClientIndex(req, clients) {
    return normalizeClientIndex(req.cookies.active_account, clients);
}

function createRpcUploader() {
    const uploadDir = path.join(__dirname, 'public', 'uploads', 'rpc');
    if (!fs.existsSync(uploadDir)) fs.mkdirSync(uploadDir, { recursive: true });

    const storage = multer.diskStorage({
        destination: (req, file, cb) => cb(null, uploadDir),
        filename: (req, file, cb) => {
            const ext = path.extname(file.originalname).toLowerCase();
            cb(null, `${Date.now()}-${crypto.randomBytes(4).toString('hex')}${ext}`);
        },
    });

    const upload = multer({
        storage,
        limits: { fileSize: 8 * 1024 * 1024 },
        fileFilter: (req, file, cb) => {
            const allowed = ['.jpg', '.jpeg', '.png', '.gif', '.webp'];
            const ext = path.extname(file.originalname).toLowerCase();
            if (allowed.includes(ext)) cb(null, true);
            else cb(new Error('Only image files are allowed'));
        },
    });

    return { rpcUpload: upload, RPC_UPLOAD_DIR: uploadDir };
}

function mountEmbeddedWorker(app) {
    // SLIM_MODE: worker lokal tidak dipasang agar Chromium/sharp tidak pernah
    // di-load; job tetap bisa lewat WORKER_PUBLIC_URL (workerProxy).
    // Pasang stub 503 di /worker-api agar panggilan lokal tidak jatuh ke
    // mountAuth() yang mengembalikan 401 (dan memicu "Session expired" di SPA).
    if (config.SLIM_MODE) {
        console.log('[embedded-worker] skipped (SLIM_MODE=1). Jobs use external worker if configured.');
        app.use('/worker-api', (req, res) => {
            res.status(503).json({
                success: false,
                error: 'Embedded worker nonaktif karena SLIM_MODE=1. Set SLIM_MODE=0 di .env (atau start via node boot.js), atau gunakan WORKER_MODE=remote.',
            });
        });
        return null;
    }
    try {
        const mountEmbeddedWorkerApi = require('../worker/mount');
        return mountEmbeddedWorkerApi(app) || null;
    } catch (e) {
        console.error('[embedded-worker] failed to mount:', e.message);
        return null;
    }
}

// HTTPS asli request berdasarkan konfigurasi Express trust proxy. Dipakai
// KHUSUS untuk memilih varian header keamanan — sengaja tidak memakai
// COOKIE_SECURE, supaya salah-set env itu tidak memaksa upgrade aset ke https.
function isHttpsRequest(req) {
    return Boolean(req.secure || req.protocol === 'https');
}

// Hash SHA-256 untuk setiap <script> inline di shell SPA (theme bootstrap).
// Dihitung dari file build itu sendiri, jadi `npm run build` di web/ tidak
// mematahkan CSP dan script-src tetap tanpa 'unsafe-inline'.
function inlineScriptHashes(shellPath) {
    try {
        // HTML5 menormalisasi CRLF/CR ke LF sebelum menghitung hash CSP inline script.
        const html = fs.readFileSync(shellPath, 'utf8').replace(/\r\n?/g, '\n');
        return [...html.matchAll(/<script(?![^>]*\bsrc\s*=)[^>]*>([\s\S]*?)<\/script>/gi)]
            .map((match) => match[1])
            .filter((code) => code.trim().length > 0)
            .map((code) => `'sha256-${crypto.createHash('sha256').update(code, 'utf8').digest('base64')}'`);
    } catch {
        return [];
    }
}

function createSecurityHeaders({ https, scriptHashes }) {
    return helmet({
        contentSecurityPolicy: {
            directives: {
                defaultSrc: ["'self'"],
                baseUri: ["'self'"],
                formAction: ["'self'"],
                frameAncestors: ["'self'"],
                imgSrc: ["'self'", 'data:', 'https:'],
                scriptSrc: ["'self'", ...scriptHashes],
                styleSrc: ["'self'", "'unsafe-inline'"],
                fontSrc: ["'self'", 'data:'],
                connectSrc: ["'self'"],
                objectSrc: ["'none'"],
                // Helmet menyuntikkan upgrade-insecure-requests dari default.
                // Di origin http:// (Pterodactyl allocation, LAN, tunnel tanpa
                // TLS) direktif itu memaksa browser meminta /assets/* lewat
                // https://host:port → ERR_SSL_PROTOCOL_ERROR dan dashboard
                // blank. Jadi hanya dikirim bila request memang HTTPS.
                upgradeInsecureRequests: https ? [] : null,
            },
        },
        crossOriginEmbedderPolicy: false,
        crossOriginResourcePolicy: { policy: 'same-site' },
        // COOP + Origin-Agent-Cluster hanya berlaku di origin tepercaya
        // (https / localhost). Di http:// browser mengabaikannya dan hanya
        // mencetak warning, jadi jangan dikirim untuk request non-HTTPS.
        crossOriginOpenerPolicy: https ? { policy: 'same-origin' } : false,
        originAgentCluster: https,
        strictTransportSecurity: https ? { maxAge: 31536000, includeSubDomains: true } : false,
    });
}

function mountSecurityHeaders(app) {
    // helmet (#22b): CSP + header keamanan standar. Catatan CSP:
    // - img-src mengizinkan CDN Discord (avatar user/guild dari
    //   displayAvatarURL) + data: (gambar inline).
    // - upgrade-insecure-requests kondisional (lihat createSecurityHeaders).
    // - COEP dimatikan (avatar CDN tidak menjamin header CORP), CORP
    //   'same-site' agar /uploads tetap bisa di-fetch lintas subdomain
    //   tunnel oleh Discord (fetch server-side tidak terpengaruh CORP).
    const scriptHashes = inlineScriptHashes(SPA_SHELL_PATH);
    if (scriptHashes.length) {
        console.log(`[dashboard] CSP inline-script hash: ${scriptHashes.join(', ')}`);
    }
    const httpsHeaders = createSecurityHeaders({ https: true, scriptHashes });
    const httpHeaders = createSecurityHeaders({ https: false, scriptHashes });
    app.use((req, res, next) => (isHttpsRequest(req) ? httpsHeaders : httpHeaders)(req, res, next));
}

function buildSessionPayload(req, clients, activeIndex) {
    const client = clients[activeIndex];
    const statusManager = require('../commands/statusManager');
    let statusData = {};
    try {
        statusData = statusManager.loadData(activeIndex + 1) || {};
    } catch { /* status belum tersedia */ }

    return {
        success: true,
        authenticated: true,
        username: client.user?.username || client.user?.tag || null,
        tag: client.user?.tag || null,
        discriminator: client.user?.discriminator || null,
        avatarUrl: client.user?.displayAvatarURL?.({ size: 128 }) || null,
        accounts: getAvailableAccounts(clients),
        activeAccount: activeIndex,
        guildCount: client.guilds?.cache?.size ?? 0,
        commandCount: client.commands ? client.commands.size : 0,
        status: statusData.status || client.presence?.status || 'online',
        customStatus: statusData.custom_status || '',
        emoji: statusData.emoji || '',
        latency: typeof client.ws?.ping === 'number' ? client.ws.ping : -1,
        uptimeSeconds: Math.floor((client.uptime || 0) / 1000),
    };
}

function mountAuth(app, clients) {
    const failedLoginAttempts = new Map();
    const activeSessions = new Map();
    const MAX_FAILED_LOGIN_ENTRIES = 5000;
    const MAX_ACTIVE_SESSIONS = 1000;

    function setCappedMapEntry(map, key, value, maxSize) {
        if (map.has(key)) {
            map.delete(key);
        } else if (map.size >= maxSize) {
            const oldestKey = map.keys().next().value;
            if (oldestKey !== undefined) map.delete(oldestKey);
        }
        map.set(key, value);
    }

    // Sesi sliding expiry (#28): sesi bertahan selama dipakai (idle timeout
    // 24 jam, dihitung dari lastSeenAt), dengan batas absolut 7 hari sejak
    // dibuat — dicabut paksa walau masih aktif. Diubah via env bila perlu.
    const envMs = (name, fallback) => {
        const n = Number(process.env[name]);
        return Number.isFinite(n) && n > 0 ? n : fallback;
    };
    const SESSION_IDLE_TIMEOUT_MS = envMs('SESSION_IDLE_TIMEOUT_MS', 24 * 60 * 60 * 1000);
    const SESSION_MAX_AGE_MS = envMs('SESSION_MAX_AGE_MS', 7 * 24 * 60 * 60 * 1000);

    // Kembalikan sesi hanya bila masih berlaku; sesi kedaluwarsa langsung
    // dihapus (fail-closed — jangan biarkan sesi mati bisa dipakai lagi).
    function getValidSession(token) {
        const session = token ? activeSessions.get(token) : null;
        if (!session) return null;
        const lastSeen = session.lastSeenAt || session.createdAt;
        if (
            Date.now() - lastSeen > SESSION_IDLE_TIMEOUT_MS ||
            Date.now() - session.createdAt > SESSION_MAX_AGE_MS
        ) {
            activeSessions.delete(token);
            return null;
        }
        return session;
    }

    const sessionCleaner = setInterval(() => {
        const now = Date.now();
        for (const [token, session] of activeSessions) {
            const lastSeen = session.lastSeenAt || session.createdAt;
            if (now - lastSeen > SESSION_IDLE_TIMEOUT_MS || now - session.createdAt > SESSION_MAX_AGE_MS) {
                activeSessions.delete(token);
            }
        }
        // failedLoginAttempts (#27f): entri yang blokirnya sudah lewat (atau
        // tidak pernah memblokir — hanya 1-2 gagal) dihapus, supaya Map ini
        // tidak tumbuh tanpa batas. Jendela 3-strikes efektif menjadi ~1 jam.
        for (const [ip, record] of failedLoginAttempts) {
            if (!record || record.blockedUntil <= now) failedLoginAttempts.delete(ip);
        }
    }, 3600000);
    if (sessionCleaner.unref) sessionCleaner.unref();

    const loginLimiter = rateLimit({
        windowMs: Number(process.env.LOGIN_RATE_LIMIT_WINDOW_MS || 5 * 60 * 1000),
        max: Number(process.env.LOGIN_RATE_LIMIT_MAX || 10),
        standardHeaders: true,
        legacyHeaders: false,
        handler: (req, res) => res.status(429).json({ success: false, error: 'Too many login attempts. Try again later.' }),
    });

    app.post('/api/login', loginLimiter, async (req, res) => {
        const { username, password } = req.body;
        const ip = req.ip;
        const record = failedLoginAttempts.get(ip);

        if (record && record.blockedUntil > Date.now()) {
            const remaining = Math.ceil((record.blockedUntil - Date.now()) / 1000 / 60);
            return res.status(429).json({ success: false, error: `Too many attempts. Blocked for ${remaining} mins.` });
        }

        const envUser = process.env.APP_USER;
        const envPass = process.env.APP_PASS;
        if (!envUser || !envPass) {
            return res.status(503).json({ success: false, error: 'Login setup missing in .env (APP_USER/APP_PASS).' });
        }

        const userMatch = safeTimingSafeEqual(username, envUser);
        const passMatch = safeTimingSafeEqual(password, envPass);
        if (!userMatch || !passMatch) {
            const r = record || { count: 0, blockedUntil: 0 };
            r.count++;
            if (r.count >= 3) {
                r.blockedUntil = Date.now() + 5 * 60 * 1000;
                r.count = 0;
            }
            setCappedMapEntry(failedLoginAttempts, ip, r, MAX_FAILED_LOGIN_ENTRIES);
            return res.status(401).json({ success: false, error: 'Invalid Credentials or Key.' });
        }

        console.log(`[dashboard] login success from ${ip}`);
        failedLoginAttempts.delete(ip);
        const prevToken = req.cookies?.auth_token;
        if (prevToken) activeSessions.delete(prevToken);
        const sessionToken = crypto.randomBytes(48).toString('hex');
        const now = Date.now();
        setCappedMapEntry(activeSessions, sessionToken, { createdAt: now, lastSeenAt: now }, MAX_ACTIVE_SESSIONS);
        res.cookie('auth_token', sessionToken, sessionCookieOptions(req, SESSION_IDLE_TIMEOUT_MS));
        // Rotate token CSRF saat login (session fixation defense-in-depth).
        issueCsrfToken(req, res);
        res.json({ success: true });
    });

    // Bootstrap data untuk SPA (pengganti injeksi locals saat era EJS).
    app.get('/api/session', (req, res) => {
        const token = req.cookies.auth_token;
        const session = getValidSession(token);
        if (!session) return res.status(401).json({ success: false, error: 'Unauthorized' });
        // Sliding expiry: aktivitas memperpanjang sesi + cookie-nya.
        session.lastSeenAt = Date.now();
        res.cookie('auth_token', token, sessionCookieOptions(req, SESSION_IDLE_TIMEOUT_MS));

        const activeIndex = getActiveClientIndex(req, clients);
        const client = clients[activeIndex];
        if (!client || !client.user) {
            return res.json({ success: true, authenticated: true, waiting: true, accounts: getAvailableAccounts(clients), activeAccount: activeIndex });
        }
        res.json(buildSessionPayload(req, clients, activeIndex));
    });

    app.use((req, res, next) => {
        const activeIndex = getActiveClientIndex(req, clients);
        req.client = clients[activeIndex];
        req.accountIndex = activeIndex;

        // /uploads/rpc/ harus publik (GET/HEAD) supaya server Discord bisa fetch gambar
        // RPC yang diupload lewat RichPresence.getExternal.
        // Asset build SPA (/assets/*) juga publik — bundle hashed tidak sensitif,
        // dan HARUS terlayani sebelum guard agar tidak ketelan shell HTML.
        if (
            req.path === '/api/login' ||
            ((req.method === 'GET' || req.method === 'HEAD') && isPublicRpcUploadPath(req.path)) ||
            req.path.startsWith('/assets/') ||
            req.path === '/favicon.ico'
        ) return next();

        const token = req.cookies.auth_token;
        const session = getValidSession(token);

        if (!session) {
            if (wantsJson(req)) return res.status(401).json({ success: false, error: 'Unauthorized' });
            // Era SPA: halaman /login EJS sudah tidak ada — sajikan shell SPA
            // agar layar login ditangani client-side, bukan redirect ke route mati.
            if (req.method === 'GET' && fs.existsSync(SPA_SHELL_PATH)) {
                return res.sendFile(SPA_SHELL_PATH);
            }
            // Shell tidak ada: JANGAN redirect ke /login (potensi redirect loop) —
            // jawab eksplisit supaya klien tahu build SPA belum ada.
            return res.status(503).type('text').send('Dashboard shell not built. Run `npm run build` inside web/.');
        }
        session.lastSeenAt = Date.now();
        // Rolling cookie: perpanjang masa berlaku cookie selama sesi aktif,
        // supaya sliding expiry tidak dipatahkan cookie yang kedaluwarsa.
        res.cookie('auth_token', token, sessionCookieOptions(req, SESSION_IDLE_TIMEOUT_MS));

        if (!req.client) {
            // Bot masih loading — SPA GET tetap dilayani agar bisa menampilkan
            // waiting state; semua /api dan semua non-GET mengembalikan 503 JSON.
            if (wantsJson(req) || req.method !== 'GET') {
                return res.status(503).json({ success: false, waiting: true, error: 'Waiting for accounts to load...' });
            }
        }

        next();
    });

    app.post('/api/logout', (req, res) => {
        const token = req.cookies.auth_token;
        if (token) activeSessions.delete(token);
        res.clearCookie('auth_token', clearSessionCookieOptions(req));
        clearCsrfToken(req, res);
        res.json({ success: true });
    });

    // Cabut SEMUA sesi (semua browser/perangkat) — untuk dipakai bila sesi
    // dicurigai bocor. Sesi pemanggil sendiri ikut tercabut.
    app.post('/api/logout-all', (req, res) => {
        const count = activeSessions.size;
        activeSessions.clear();
        res.clearCookie('auth_token', clearSessionCookieOptions(req));
        clearCsrfToken(req, res);
        console.log(`[dashboard] logout-all: ${count} session(s) revoked from ${req.ip}`);
        res.json({ success: true, revoked: count });
    });

    // GET /logout DIHAPUS (#22a): logout adalah aksi state-changing dan
    // tidak boleh jadi GET (rentan CSRF via <img>/link). Frontend sudah
    // memakai POST /api/logout (topbar + command palette).

    app.post('/switch-account', (req, res) => {
        const idx = normalizeClientIndex(req.body.index, clients);
        res.cookie('active_account', idx, accountCookieOptions(req));
        if (wantsJson(req)) return res.json({ success: true, activeAccount: idx });
        // Redirect hanya boleh same-origin — header Referrer bisa dipalsukan
        // lewat form lintas situs (open redirect).
        let target = '/';
        const ref = req.get('Referrer');
        if (ref) {
            try {
                const u = new URL(ref);
                const candidate = u.pathname + (u.search || '');
                if (
                    (u.protocol === 'http:' || u.protocol === 'https:') &&
                    u.host === req.headers.host &&
                    candidate.startsWith('/') &&
                    !candidate.startsWith('//') &&
                    !candidate.startsWith('/\\')
                ) {
                    target = candidate;
                }
            } catch { /* referrer bukan URL valid */ }
        }
        res.redirect(target);
    });
}

function startDashboard(clients) {
    const app = express();
    // PORT terpusat via utils/config.js (#27e): default 2105 — BUKAN lagi
    // 3000. Di produksi PORT umumnya sudah diset di .env, jadi tidak ada
    // perubahan; tanpa PORT, dashboard kini listen di 2105.
    const port = config.PORT;
    const host = config.HOST;
    const uploadCtx = createRpcUploader();

    app.disable('x-powered-by');
    // Trust proxy dikonfigurasi lewat env TRUST_PROXY (default false).
    // Set TRUST_PROXY=1 / true / loopback bila di belakang reverse proxy / tunnel.
    app.set('trust proxy', parseTrustProxy());
    // Mitigasi Node2Shell (#1): matikan inflate body-parser supaya payload
    // Content-Encoding: br tidak pernah mencapai decoder Brotli Node.
    // Ini hanya menutup jalur body-parser — upgrade runtime Node ke versi
    // patch (>=22.23.4) tetap WAJIB (lihat docs/security-notes.md).
    app.use(express.urlencoded({ extended: true, inflate: false }));
    app.use(express.json({ inflate: false }));
    app.use((req, res, next) => {
        if (req.body === undefined) req.body = {};
        next();
    });
    app.use(cookieParser());

    // Health check ringan (#15) untuk monitor eksternal (UptimeRobot):
    // TANPA auth, TANPA dirSizeBytes — hanya {status:'ok'}. Didaftarkan
    // sebelum auth guard supaya monitor tidak butuh sesi.
    app.get('/api/health', (req, res) => res.json({ status: 'ok' }));

    // Security headers dipasang SEBELUM embedded worker agar /worker-api/*
    // ikut menerima header Helmet.
    mountSecurityHeaders(app);
    const embeddedWorker = mountEmbeddedWorker(app);
    // Kompresi gzip (#27c): CSS/JS SPA diserve mentah sebelumnya.
    // Skip SSE endpoint (/api/events) so streamed chunks are never buffered.
    app.use(compression({
        filter: (req, res) => (req.path === '/api/events' ? false : compression.filter(req, res)),
    }));

    // Static asset SPA dipasang SEBELUM CSRF & auth guard agar bundle hashed
    // (/assets/*.js) tidak pernah menerima Set-Cookie: csrf-token=... dan
    // tetap cacheable immutable. index: false memastikan GET / tetap lewat
    // csrfProtection (menerbitkan cookie CSRF) lalu ke auth guard / SPA fallback.
    const webDist = path.join(__dirname, '..', 'web', 'dist');
    if (fs.existsSync(webDist)) {
        app.use(express.static(webDist, {
            index: false,
            setHeaders(res, filePath) {
                // Bundle hashed (/assets/*.hash.js) boleh cache permanen;
                // index.html dan file lain tetap tanpa long-cache.
                const norm = String(filePath).replace(/\\/g, '/');
                if (norm.includes('/assets/')) {
                    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
                }
            },
        }));
    }

    // Proteksi CSRF double-submit (#22a) — berlaku untuk semua route
    // dashboard di bawah ini; /worker-api/* sudah ter-mount di atas dan
    // dikecualikan (auth x-worker-key, bukan cookie).
    app.use(csrfProtection);

    mountAuth(app, clients);
    if (embeddedWorker && typeof embeddedWorker.mountPostAuthFiles === 'function') {
        embeddedWorker.mountPostAuthFiles(app);
    }
    // Paritas dgn asli: logging rute opsional (DASHBOARD_ROUTE_LOGS=1) tetap
    // tersedia, dipasang setelah guard agar hanya request tervalidasi yang dilog.
    app.use(require('./middleware/requestLogger')());

    const ctx = { clients, ...uploadCtx };
    require('./home.routes')(app, ctx);
    require('./quest.routes')(app, ctx);
    require('./sniper.routes')(app, ctx);
    require('./events.routes')(app, ctx);
    require('./stream.routes')(app, ctx);
    require('./farming.routes')(app, ctx);
    require('./afk.routes')(app, ctx);
    require('./commands.routes')(app, ctx);
    require('./music.routes')(app, ctx);
    require('./cloner.routes')(app, ctx);
    require('./username-watch.routes')(app, ctx);

    require('./routes/system')(app, { dashboardDir: __dirname, projectRoot: path.join(__dirname, '..') });
    require('./routes/workerProxy')(app);
    require('./routes/debug')(app, { clients });

    const opsRoutePath = path.join(__dirname, 'routes', 'ops.js');
    if (fs.existsSync(opsRoutePath)) {
        require('./routes/ops')(app, { clients, dashboardDir: __dirname, projectRoot: path.join(__dirname, '..') });
    }

    require('./routes/disabled')(app);

    // Uploads dilayani setelah auth guard (dibypass publik di dalam guard).
    app.use('/uploads', express.static(path.join(__dirname, 'public', 'uploads')));

    // SPA fallback: semua GET non-API menampilkan shell aplikasi.
    if (fs.existsSync(webDist)) {
        app.use((req, res, next) => {
            if (req.method !== 'GET') return next();
            if (
                req.path.startsWith('/api') ||
                req.path.startsWith('/worker-api') ||
                req.path.startsWith('/uploads') ||
                req.path.startsWith('/assets/')
            ) return next();
            res.sendFile(path.join(webDist, 'index.html'));
        });
    } else {
        console.warn('[dashboard] web/dist not found — run `npm run build` inside web/.');
    }

    // Error handler terakhir: tanpa ini, sync throw di handler/middleware
    // (file JSON korup, dsb.) menghasilkan HTML default Express dan async
    // throw membuat request tergantung. Kontrak API tetap JSON.
    // Pesan error generik ke klien (#22c): detail (termasuk stack) hanya
    // ke log server — pesan 5xx mentah bisa membocorkan path absolut atau
    // detail library. Error 4xx (validasi klien) tetap memakai pesannya.
    app.use((err, req, res, next) => {
        const status = err.status || err.statusCode || 500;
        console.error('[dashboard:error]', err.stack || err.message || err);
        if (res.headersSent) return next(err);
        const message = status >= 500 ? 'Internal server error' : (err.message || 'Request failed');
        if (wantsJson(req)) return res.status(status).json({ success: false, error: message });
        res.status(status).type('text').send(message);
    });

    // HOST via env (#22d): default tetap 0.0.0.0 agar setup Pterodactyl
    // tidak rusak; bila dashboard hanya diakses lewat cloudflared, set
    // HOST=127.0.0.1 di .env (lihat docs/security-notes.md).
    return app.listen(port, host, () => console.log(`Dashboard is running on http://${host}:${port}`));
}

startDashboard._security = {
    parseTrustProxy,
    isPublicRpcUploadPath,
    isHttpsRequest,
    inlineScriptHashes,
    createSecurityHeaders,
    SPA_SHELL_PATH,
};

module.exports = startDashboard;
