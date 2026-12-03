// Store original console methods
const originalLog = console.log;
const originalError = console.error;
const originalWarn = console.warn;

// ─── Redaksi secret (#6) ─────────────────────────────────────────────────────
// Error dari klien HTTP / log ceroboh bisa mengandung secret. Setiap baris
// yang akan dikirim ke webhook Discord dilewatkan redactSecrets() dulu.
// Pola yang disamarkan: assignment token/secret/password/api-key/authorization,
// header Authorization/Bearer, URL webhook Discord, dan x-worker-key.
const REDACT_PATTERNS = [
    // URL webhook Discord (berisi token di path-nya)
    { re: /https:\/\/discord(?:app)?\.com\/api\/webhooks\/[^\s"'`]+/gi, sub: '[REDACTED DISCORD WEBHOOK URL]' },
    { re: /https:\/\/(?:canary|ptb)\.discord(?:app)?\.com\/api\/webhooks\/[^\s"'`]+/gi, sub: '[REDACTED DISCORD WEBHOOK URL]' },
    // Raw Discord user/bot tokens (standard 3-part dot-separated & mfa. tokens)
    { re: /(?<![A-Za-z0-9_-])mfa\.[A-Za-z0-9_-]{80,}(?![A-Za-z0-9_-])/g, sub: '[REDACTED DISCORD TOKEN]' },
    { re: /(?<![A-Za-z0-9_-])[A-Za-z0-9_-]{24,32}\.[A-Za-z0-9_-]{6}\.[A-Za-z0-9_-]{27,}(?![A-Za-z0-9_-])/g, sub: '[REDACTED DISCORD TOKEN]' },
    // Standalone API keys (OpenAI / HuggingFace)
    { re: /(?<![A-Za-z0-9_-])sk-[A-Za-z0-9_-]{20,}(?![A-Za-z0-9_-])/g, sub: '[REDACTED API KEY]' },
    { re: /(?<![A-Za-z0-9_-])hf_[A-Za-z0-9]{20,}(?![A-Za-z0-9_-])/g, sub: '[REDACTED API KEY]' },
    // Header Authorization: Bearer / Bot / Basic <token>
    { re: /(authorization["'\s:=]+)(?:(?:bearer|bot|basic)\s+)?[A-Za-z0-9._~+/-]{6,}/gi, sub: '$1[REDACTED]' },
    // x-worker-key: <value> (header maupun JSON)
    { re: /(x-worker-key["'\s:=]+)[^\s"',}]+/gi, sub: '$1[REDACTED]' },
    // Assignment: token=... / "password": "..." / api_key: ... (JSON maupun query string)
    { re: /((?:["']?(?:token|secret|password|passwd|pwd|pass|api[_-]?key|apikey|ai[_-]?api|auth|session|cookie)["']?\s*[:=]\s*["']?))[^\s"',;&}]{4,}/gi, sub: '$1[REDACTED]' },
    // Query string: ?token=... &api_key=...
    { re: /([?&](?:token|secret|pass|password|api[_-]?key|apikey|ai[_-]?api|auth)[=])[^\s&"'`]+/gi, sub: '$1[REDACTED]' },
];

function redactSecrets(text) {
    let out = String(text == null ? '' : text);
    for (const { re, sub } of REDACT_PATTERNS) out = out.replace(re, sub);
    return out;
}

function redactArg(arg) {
    if (typeof arg === 'string') return redactSecrets(arg);
    if (arg instanceof Error) return redactSecrets(arg.stack || arg.message || String(arg));
    return arg;
}

function formatMessage(args) {
    return args.map(arg => {
        if (typeof arg === 'object') {
            try {
                return arg instanceof Error ? arg.stack || arg.message : JSON.stringify(arg, null, 2);
            } catch (e) {
                return '[Circular Object or Error stringifying]';
            }
        }
        return String(arg);
    }).join(' ');
}

// ─── Antrean + batch webhook (#6) ────────────────────────────────────────────
// Sebelumnya: setiap baris console.* = 1 HTTPS POST ke Discord (socket churn,
// 429, tekanan event loop). Sekarang: baris dikumpulkan, didedup, lalu dikirim
// sebagai SATU POST berisi s.d. 10 embed setiap FLUSH_INTERVAL_MS.
// Log lokal (stdout/stderr) tidak berubah — tetap langsung, tanpa tunda.

const FLUSH_INTERVAL_MS = Math.max(1000, Number(process.env.LOG_WEBHOOK_FLUSH_MS) || 5000);
const MAX_EMBEDS_PER_POST = 10;
const MAX_EMBED_CHARS_PER_POST = 5500;
const MAX_QUEUE = 500; // batas darurat: log tertua dibuang bila antrean penuh

const logQueue = []; // { type, content, count, firstAt }
let flushTimer = null;
let flushInFlight = null;

function enqueueLog(type, content) {
    const clean = redactSecrets(content);
    if (!clean) return;

    // Dedup: baris identik yang berulang digabung jadi satu entri "×N".
    const last = logQueue[logQueue.length - 1];
    if (last && last.type === type && last.content === clean) {
        last.count++;
        return;
    }

    logQueue.push({ type, content: clean, count: 1, firstAt: Date.now() });
    if (logQueue.length > MAX_QUEUE) {
        // Buang yang tertua, tapi simpan penanda supaya kehilangan terlihat.
        logQueue.splice(0, logQueue.length - MAX_QUEUE);
        logQueue.unshift({ type: 'warn', content: '[logger] antrean log penuh, log tertua dibuang', count: 1, firstAt: Date.now() });
    }
}

function sendToWebhook(content, type) {
    if (!process.env.WEBHOOK) return;
    // Dipertahankan sebagai API lama: enqueue, bukan kirim langsung.
    enqueueLog(type, content);
}

function flushOneBatch(timeoutMs = 3000) {
    if (logQueue.length === 0) return Promise.resolve(false);
    const webhookUrl = process.env.WEBHOOK;
    if (!webhookUrl) {
        logQueue.length = 0;
        return Promise.resolve(false);
    }

    const batch = logQueue.splice(0, MAX_EMBEDS_PER_POST);

    const colors = {
        log: 0x3498db, // Blue
        warn: 0xf1c40f, // Yellow
        error: 0xe74c3c // Red
    };

    const titles = {
        log: 'Terminal Log',
        warn: 'Terminal Warning',
        error: 'Terminal Error',
    };

    const embeds = [];
    const remainder = [];
    let totalChars = 0;

    for (let i = 0; i < batch.length; i++) {
        const entry = batch[i];
        let description = entry.content;
        if (entry.count > 1) description += `\n(x${entry.count} identical)`;
        if (description.length > 4000) {
            description = description.substring(0, 4000) + '\n...[TRUNCATED]';
        }
        const embed = {
            title: titles[entry.type] || titles.log,
            description: `\`\`\`js\n${description}\n\`\`\``,
            color: colors[entry.type] ?? colors.log,
            timestamp: new Date(entry.firstAt).toISOString(),
        };
        const embedChars = embed.title.length + embed.description.length;
        if (embeds.length > 0 && totalChars + embedChars > MAX_EMBED_CHARS_PER_POST) {
            remainder.push(...batch.slice(i));
            break;
        }
        embeds.push(embed);
        totalChars += embedChars;
    }

    if (remainder.length > 0) {
        logQueue.unshift(...remainder);
    }

    const payload = { embeds };

    const http = require('http');
    const https = require('https');
    const { URL } = require('url');

    const reqTimeoutMs = Math.max(100, Math.min(3000, Number(timeoutMs) || 3000));

    return new Promise((resolve) => {
        let settled = false;
        const done = (canContinue) => {
            if (!settled) {
                settled = true;
                resolve(Boolean(canContinue));
            }
        };

        try {
            const payloadStr = JSON.stringify(payload);
            const parsedUrl = new URL(webhookUrl);
            if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
                throw new Error(`Unsupported webhook protocol: ${parsedUrl.protocol}`);
            }
            const isHttp = parsedUrl.protocol === 'http:';
            const transport = isHttp ? http : https;
            const options = {
                hostname: parsedUrl.hostname,
                port: parsedUrl.port ? Number(parsedUrl.port) : (isHttp ? 80 : 443),
                path: parsedUrl.pathname + parsedUrl.search,
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Content-Length': Buffer.byteLength(payloadStr)
                }
            };

            const req = transport.request(options, (res) => {
                // 429 dari Discord: jangan kirim ulang batch yang sama (log boleh
                // hilang, socket churn tidak). Stop draining agar tidak terus 429.
                const okToContinue = res.statusCode >= 200 && res.statusCode < 300;
                res.resume();
                res.once('end', () => done(okToContinue));
                res.once('close', () => done(okToContinue));
            });

            req.setTimeout(reqTimeoutMs, () => {
                req.destroy();
                done(false);
            });

            req.on('error', (err) => {
                originalError('Failed to send log to webhook:', redactSecrets(err.message));
                done(false);
            });

            req.once('close', () => done(false));

            req.write(payloadStr);
            req.end();
        } catch (err) {
            originalError('Failed to send log to webhook url error:', redactSecrets(err.message));
            done(false);
        }
    });
}

function flushLogQueue(options = {}) {
    const opts = typeof options === 'number'
        ? { timeoutMs: options }
        : (options && typeof options === 'object' ? options : {});
    const maxBatches = Number.isFinite(opts.maxBatches) && opts.maxBatches > 0
        ? Math.floor(opts.maxBatches)
        : 50;
    const timeoutMs = Number.isFinite(opts.timeoutMs) && opts.timeoutMs > 0
        ? opts.timeoutMs
        : 2500;

    // Periodic single-batch flushes skip if a flush is already active
    if (flushInFlight && maxBatches === 1) return flushInFlight;

    const deadline = Date.now() + timeoutMs;
    const prevInFlight = flushInFlight;

    let currentPromise = null;
    currentPromise = (async () => {
        try {
            if (prevInFlight) {
                await prevInFlight.catch(() => {});
            }

            let sentBatches = 0;
            while (logQueue.length > 0 && sentBatches < maxBatches) {
                const remainingMs = deadline - Date.now();
                if (remainingMs <= 0) break;
                const okToContinue = await flushOneBatch(remainingMs);
                sentBatches += 1;
                if (!okToContinue) break;
            }
        } finally {
            if (flushInFlight === currentPromise) {
                flushInFlight = null;
            }
        }
    })();

    flushInFlight = currentPromise;
    return currentPromise;
}

function initLogger() {
    console.log = function (...args) {
        originalLog.apply(console, args.map(redactArg));
        if (!process.env.WEBHOOK) return;
        sendToWebhook(formatMessage(args), 'log');
    };

    console.error = function (...args) {
        originalError.apply(console, args.map(redactArg));
        if (!process.env.WEBHOOK) return;
        sendToWebhook(formatMessage(args), 'error');
    };

    console.warn = function (...args) {
        originalWarn.apply(console, args.map(redactArg));
        if (!process.env.WEBHOOK) return;
        sendToWebhook(formatMessage(args), 'warn');
    };

    if (!flushTimer) {
        flushTimer = setInterval(() => { void flushLogQueue({ maxBatches: 1 }); }, FLUSH_INTERVAL_MS);
        if (typeof flushTimer.unref === 'function') flushTimer.unref();
    }
}

function stopLogger() {
    if (flushTimer) {
        clearInterval(flushTimer);
        flushTimer = null;
    }
}

module.exports = { initLogger, stopLogger, redactSecrets, flushLogQueue, _logQueue: logQueue, _enqueueLog: enqueueLog };
