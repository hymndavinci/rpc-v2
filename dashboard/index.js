const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const multer = require('multer');
const cookieParser = require('cookie-parser');
const rateLimit = require('express-rate-limit');

function isSecureRequest(req) {
    return Boolean(
        req.secure ||
        String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https' ||
        process.env.COOKIE_SECURE === 'true'
    );
}

function sessionCookieOptions(req, maxAge = 24 * 60 * 60 * 1000) {
    return { httpOnly: true, sameSite: 'strict', secure: isSecureRequest(req), maxAge, path: '/' };
}

function accountCookieOptions(req, maxAge = 24 * 60 * 60 * 1000) {
    return { httpOnly: false, sameSite: 'strict', secure: isSecureRequest(req), maxAge, path: '/' };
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
            };
        })
        .filter(Boolean);
}

function getFirstAvailableClientIndex(clients) {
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
    try {
        const mountEmbeddedWorkerApi = require('../worker/mount');
        mountEmbeddedWorkerApi(app);
    } catch (e) {
        console.error('[embedded-worker] failed to mount:', e.message);
    }
}

function mountSecurityHeaders(app) {
    app.use((req, res, next) => {
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Referrer-Policy', 'same-origin');
        res.setHeader('X-Frame-Options', 'SAMEORIGIN');
        next();
    });
}

function mountAuth(app, clients) {
    const failedLoginAttempts = new Map();
    const activeSessions = new Map();

    const sessionCleaner = setInterval(() => {
        const now = Date.now();
        for (const [token, session] of activeSessions) {
            if (now - session.createdAt > 24 * 60 * 60 * 1000) activeSessions.delete(token);
        }
    }, 3600000);
    if (sessionCleaner.unref) sessionCleaner.unref();

    app.get('/login', (req, res) => {
        if (req.cookies.auth_token && activeSessions.has(req.cookies.auth_token)) return res.redirect('/');
        res.render('login');
    });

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
            return res.json({ success: false, error: `Too many attempts. Blocked for ${remaining} mins.` });
        }

        const envUser = process.env.APP_USER || process.env.USERNAME;
        const envPass = process.env.APP_PASS || process.env.PASS;
        if (!envUser || !envPass) return res.json({ success: false, error: 'Login setup missing in .env (APP_USER/APP_PASS).' });

        if (username !== envUser || password !== envPass) {
            const r = record || { count: 0, blockedUntil: 0 };
            r.count++;
            if (r.count >= 3) {
                r.blockedUntil = Date.now() + 5 * 60 * 1000;
                r.count = 0;
            }
            failedLoginAttempts.set(ip, r);
            return res.json({ success: false, error: 'Invalid Credentials or Key.' });
        }

        console.log(`[dashboard] login success from ${ip}`);
        failedLoginAttempts.delete(ip);
        const sessionToken = crypto.randomBytes(48).toString('hex');
        activeSessions.set(sessionToken, { createdAt: Date.now() });
        res.cookie('auth_token', sessionToken, sessionCookieOptions(req));
        res.json({ success: true });
    });

    app.use((req, res, next) => {
        const activeIndex = getActiveClientIndex(req, clients);
        const availableAccounts = getAvailableAccounts(clients);
        req.client = clients[activeIndex];
        res.locals.accountCount = availableAccounts.length;
        res.locals.availableAccounts = availableAccounts;
        res.locals.activeAccount = activeIndex;

        if (!req.client) return res.send('Waiting for bots to load...');
        if (req.path === '/login' || req.path === '/api/login' || req.path.startsWith('/css') || req.path.startsWith('/js') || req.path.startsWith('/images')) return next();

        const token = req.cookies.auth_token;
        const session = token ? activeSessions.get(token) : null;
        if (session) {
            session.lastSeenAt = Date.now();
            return next();
        }
        res.redirect('/login');
    });

    app.get('/logout', (req, res) => {
        if (req.cookies.auth_token) activeSessions.delete(req.cookies.auth_token);
        res.clearCookie('auth_token', sessionCookieOptions(req, 0));
        res.redirect('/login');
    });

    app.post('/switch-account', (req, res) => {
        const idx = normalizeClientIndex(req.body.index, clients);
        res.cookie('active_account', idx, accountCookieOptions(req));
        res.redirect(req.get('Referrer') || '/');
    });
}

module.exports = (clients) => {
    const app = express();
    const port = process.env.PORT || 3000;
    const uploadCtx = createRpcUploader();

    app.set('view engine', 'ejs');
    app.set('views', path.join(__dirname, 'views'));
    app.disable('x-powered-by');
    app.use(express.static(path.join(__dirname, 'public')));
    app.use(express.urlencoded({ extended: true }));
    app.use(express.json());
    app.use(cookieParser());

    mountEmbeddedWorker(app);
    mountSecurityHeaders(app);
    mountAuth(app, clients);
    app.use(require('./middleware/requestLogger')());

    const ctx = { clients, ...uploadCtx };
    require('./home.routes')(app, ctx);
    require('./quest.routes')(app, ctx);
    require('./afk.routes')(app, ctx);
    require('./commands.routes')(app, ctx);
    require('./music.routes')(app, ctx);
    require('./cloner.routes')(app, ctx);

    require('./routes/system')(app, { dashboardDir: __dirname, projectRoot: path.join(__dirname, '..') });
    require('./routes/workerProxy')(app);
    require('./routes/debug')(app, { clients });

    const opsRoutePath = path.join(__dirname, 'routes', 'ops.js');
    if (fs.existsSync(opsRoutePath)) {
        require('./routes/ops')(app, { clients, dashboardDir: __dirname, projectRoot: path.join(__dirname, '..') });
    }

    require('./routes/disabled')(app);

    app.listen(port, () => console.log(`Dashboard is running on http://localhost:${port}`));
};
