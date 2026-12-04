const http = require('http');
const https = require('https');
const { safeDnsLookup: defaultSafeDnsLookup } = require('../urlGuard');

module.exports = (ctx) => {
    const { fs, axios, assertPublicHttpUrl, validHttpUrl, store } = ctx;
    const dnsLookup = typeof ctx.safeDnsLookup === 'function' ? ctx.safeDnsLookup : defaultSafeDnsLookup;
    const safeHttpAgent = new http.Agent({ lookup: dnsLookup });
    const safeHttpsAgent = new https.Agent({ lookup: dnsLookup });

// Batas byte download ke disk (item #12): 25 MB, konsisten dengan batas
// attachment Discord dan cap di utils/ourinHttp.js. Sebelumnya streaming ke
// disk tanpa batas — URL jahat bisa mengisi disk tanpa henti. File parsial
// dihapus bila batas terlampaui. PERUBAHAN PERILAKU: input CONVERT (dan
// thumbnail) > 25 MB kini ditolak; sebelumnya tanpa batas.
const MAX_DOWNLOAD_BYTES = 25 * 1024 * 1024;

async function requestWithSafeRedirects({
    url,
    method = 'GET',
    responseType = 'text',
    timeout = 30_000,
    maxRedirects = 5,
    headers = {},
    maxContentLength,
    validateStatus = () => true,
    label = 'url',
    signal,
}) {
    if (signal && signal.aborted) throw new Error('Job dibatalkan');
    let current = await assertPublicHttpUrl(url, label);
    const chain = [];

    for (let hop = 0; hop <= maxRedirects; hop++) {
        if (signal && signal.aborted) throw new Error('Job dibatalkan');
        let resp;
        try {
            resp = await axios({
                url: current,
                method,
                responseType,
                timeout,
                maxRedirects: 0,
                headers,
                maxContentLength,
                validateStatus,
                httpAgent: safeHttpAgent,
                httpsAgent: safeHttpsAgent,
                ...(signal ? { signal } : {}),
            });
        } catch (err) {
            const host = (() => { try { return new URL(current).hostname; } catch { return 'unknown-host'; } })();
            const status = err.response && err.response.status ? ` HTTP ${err.response.status}` : '';
            throw new Error(`Request gagal dari ${host}${status}: ${err.message}`);
        }

        chain.push({ url: current, status: resp.status, location: resp.headers?.location || null });
        const loc = resp.headers?.location;
        const isRedirect = resp.status >= 300 && resp.status < 400 && loc;
        if (!isRedirect) {
            resp.finalUrl = current;
            resp.redirectChain = chain;
            return resp;
        }

        if (resp.data && typeof resp.data.destroy === 'function') resp.data.destroy();
        if (hop >= maxRedirects) throw new Error(`Terlalu banyak redirect (${maxRedirects})`);

        const nextUrl = new URL(loc, current).toString();
        current = await assertPublicHttpUrl(nextUrl, 'redirect location');
    }

    throw new Error('Redirect loop tidak valid');
}

async function downloadToFile(url, outputPath, timeoutMs = 120_000, signal = undefined) {
    const resp = await requestWithSafeRedirects({
        url,
        method: 'GET',
        responseType: 'stream',
        timeout: timeoutMs,
        maxRedirects: 5,
        headers: { 'User-Agent': 'Mozilla/5.0 bunnyjellycatWorker/2.2 download' },
        label: 'url',
        signal,
    });

    if (!resp || resp.status < 200 || resp.status >= 300) {
        const host = (() => { try { return new URL(resp?.finalUrl || url).hostname; } catch { return 'unknown-host'; } })();
        if (resp && resp.data && typeof resp.data.destroy === 'function') resp.data.destroy();
        throw new Error(`Download HTTP ${resp ? resp.status : 'unknown'} dari ${host}`);
    }

    const declared = Number(resp.headers?.['content-length'] || 0);
    if (declared > MAX_DOWNLOAD_BYTES) {
        if (resp.data && typeof resp.data.destroy === 'function') resp.data.destroy();
        throw new Error(`Download terlalu besar: content-length ${declared} > ${MAX_DOWNLOAD_BYTES} bytes`);
    }

    await new Promise((resolve, reject) => {
        const ws = fs.createWriteStream(outputPath);
        let received = 0;
        let failed = false;
        const unlinkPartial = () => {
            try { fs.rmSync(outputPath, { force: true, maxRetries: 3, retryDelay: 100 }); } catch {}
        };
        const cleanupSignal = () => {
            if (signal) signal.removeEventListener('abort', onAbort);
        };
        const fail = (err) => {
            if (failed) return;
            failed = true;
            cleanupSignal();
            try { resp.data.destroy(); } catch {}
            if (ws.closed) {
                unlinkPartial();
            } else {
                ws.once('close', unlinkPartial);
                try { ws.destroy(); } catch { unlinkPartial(); }
            }
            reject(err);
        };
        const onAbort = () => fail(new Error('Job dibatalkan'));
        if (signal) {
            if (signal.aborted) {
                fail(new Error('Job dibatalkan'));
                return;
            }
            signal.addEventListener('abort', onAbort, { once: true });
        }
        resp.data.on('data', (chunk) => {
            received += chunk.length;
            if (received > MAX_DOWNLOAD_BYTES) fail(new Error(`Download terlalu besar: > ${MAX_DOWNLOAD_BYTES} bytes`));
        });
        resp.data.pipe(ws);
        ws.on('finish', () => {
            cleanupSignal();
            if (!failed) resolve();
        });
        ws.on('error', fail);
        resp.data.on('error', fail);
    });
}

function safeText(input, max = 200000) {
    return String(input == null ? '' : input).slice(0, max);
}

function baseOrigin(input) {
    const u = new URL(input);
    return `${u.protocol}//${u.host}`;
}

async function fetchTextLimited(url, maxBytes = 1024 * 1024 * 3, timeout = 20000, signal = undefined) {
    if (!validHttpUrl(url)) throw new Error('URL tidak valid');
    const res = await requestWithSafeRedirects({
        url,
        method: 'GET',
        responseType: 'text',
        timeout,
        maxRedirects: 5,
        maxContentLength: maxBytes,
        headers: { 'User-Agent': 'Mozilla/5.0 bunnyjellycatWorker/2.2 utility' },
        label: 'url',
        signal,
    });
    const data = String(res.data || '');
    if (Buffer.byteLength(data) > maxBytes) throw new Error(`Response terlalu besar: > ${maxBytes} bytes`);
    return { status: res.status, headers: res.headers, data, finalUrl: res.finalUrl || url, redirectChain: res.redirectChain || [] };
}

async function fetchRouteWithSafeRedirects(route, jobId, opts = {}) {
    const req = route.request();
    const maxRedirects = opts.maxRedirects ?? 5;
    const timeout = opts.timeout ?? 60_000;
    let currentUrl = await assertPublicHttpUrl(opts.url || req.url(), 'browser request');
    let currentMethod = opts.method || (typeof req.method === 'function' ? req.method() : 'GET');
    let isFirstHop = true;

    for (let hop = 0; hop <= maxRedirects; hop++) {
        const fetchOpts = { maxRedirects: 0, timeout };
        if (!isFirstHop || opts.url) fetchOpts.url = currentUrl;
        if (!isFirstHop || opts.method) fetchOpts.method = currentMethod;
        if (isFirstHop && opts.headers) fetchOpts.headers = opts.headers;
        if (!isFirstHop && currentMethod.toUpperCase() === 'GET') fetchOpts.postData = undefined;

        const response = await route.fetch(fetchOpts);
        const status = response.status();
        const headers = typeof response.headers === 'function' ? response.headers() : {};
        const loc = headers.location || headers.Location;

        if (status >= 300 && status < 400 && loc) {
            if (hop >= maxRedirects) {
                const err = new Error(`Terlalu banyak browser redirect (${maxRedirects})`);
                err.blocked = true;
                throw err;
            }
            const nextUrl = new URL(loc, currentUrl).toString();
            try {
                currentUrl = await assertPublicHttpUrl(nextUrl, 'browser redirect');
            } catch (err) {
                err.blocked = true;
                throw err;
            }
            if (status === 303 || ((status === 301 || status === 302) && currentMethod.toUpperCase() === 'POST')) {
                currentMethod = 'GET';
            }
            isFirstHop = false;
            continue;
        }

        return { response, finalUrl: currentUrl };
    }

    const err = new Error('Browser redirect loop tidak valid');
    err.blocked = true;
    throw err;
}

async function fulfillRouteWithSafeRedirects(route, jobId, opts = {}) {
    try {
        const { response } = await fetchRouteWithSafeRedirects(route, jobId, opts);
        return route.fulfill({ response }).catch(() => {});
    } catch (err) {
        if (store && jobId) {
            store.addLog(jobId, `Browser route ${err.blocked ? 'blocked' : 'failed'}: ${err.message}`);
        }
        return route.abort(err.blocked ? 'blockedbyclient' : 'failed').catch(() => {});
    }
}

async function guardPlaywrightRoute(route, jobId, onSafeRoute) {
    const req = route.request();
    const reqUrl = req.url();

    if (/^(about|data|blob):/i.test(reqUrl)) {
        if (onSafeRoute) return onSafeRoute(route);
        return route.continue().catch(() => {});
    }

    try {
        await assertPublicHttpUrl(reqUrl, 'browser request');
    } catch (err) {
        if (store && jobId) store.addLog(jobId, `Blocked private/local browser request: ${reqUrl} (${err.message})`);
        return route.abort('blockedbyclient').catch(() => {});
    }

    if (onSafeRoute) return onSafeRoute(route);

    if (typeof route.fetch === 'function') {
        return fulfillRouteWithSafeRedirects(route, jobId);
    }

    return route.abort('blockedbyclient').catch(() => {});
}

function parseColor(input) {
    let s = String(input || '').trim().toLowerCase();
    let r, g, b;
    if (/^#?[0-9a-f]{3}$/i.test(s)) {
        s = s.replace('#','');
        r = parseInt(s[0]+s[0], 16); g = parseInt(s[1]+s[1], 16); b = parseInt(s[2]+s[2], 16);
    } else if (/^#?[0-9a-f]{6}$/i.test(s)) {
        s = s.replace('#','');
        r = parseInt(s.slice(0,2), 16); g = parseInt(s.slice(2,4), 16); b = parseInt(s.slice(4,6), 16);
    } else {
        const m = s.match(/rgba?\s*\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/);
        if (!m) throw new Error('Format color tidak valid. Pakai #hex atau rgb(r,g,b)');
        r = Number(m[1]); g = Number(m[2]); b = Number(m[3]);
    }
    for (const v of [r,g,b]) if (v < 0 || v > 255 || Number.isNaN(v)) throw new Error('RGB range harus 0-255');
    const hex = '#' + [r,g,b].map(x => x.toString(16).padStart(2,'0')).join('');
    const luminance = (0.2126*r + 0.7152*g + 0.0722*b) / 255;
    return { hex, rgb: `rgb(${r}, ${g}, ${b})`, r, g, b, luminance: Number(luminance.toFixed(3)), text: luminance > 0.55 ? 'black' : 'white' };
}

function simpleMinify(kind, content) {
    let s = safeText(content, 500000);
    if (kind === 'json') return JSON.stringify(JSON.parse(s));
    if (kind === 'css') return s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' ').replace(/\s*([{}:;,>])\s*/g, '$1').trim();
    if (kind === 'html') return s.replace(/<!--([\s\S]*?)-->/g, '').replace(/>\s+</g, '><').replace(/\s{2,}/g, ' ').trim();
    if (kind === 'js') return s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:])\/\/.*$/gm, '$1').replace(/\s+/g, ' ').trim();
    return s.replace(/\s+/g, ' ').trim();
}

    return { safeHttpAgent, safeHttpsAgent, requestWithSafeRedirects, downloadToFile, safeText, baseOrigin, fetchTextLimited, fetchRouteWithSafeRedirects, fulfillRouteWithSafeRedirects, guardPlaywrightRoute, parseColor, simpleMinify };
};
