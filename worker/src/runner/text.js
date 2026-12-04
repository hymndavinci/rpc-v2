const path = require('path');
const { Worker } = require('worker_threads');

// Isolasi regex (item #29, ReDoS): pola user dijalankan di worker thread
// dengan timeout. Timeout dispatcher TIDAK menolong di sini karena event loop
// yang terblokir membuat Promise.race tidak bisa jalan — jadi isolasi ini
// harus berdiri sendiri. Batas panjang pola + teks sebagai pertahanan kedua.
const REGEX_WORKER_PATH = path.join(__dirname, '..', 'regexWorker.js');
const MAX_PATTERN_LEN = 1000;
const REGEX_TIMEOUT_MS = 5000;

function runRegexIsolated(pattern, flags, text, timeoutMs = REGEX_TIMEOUT_MS) {
    return new Promise((resolve, reject) => {
        let settled = false;
        const done = (fn, value) => {
            if (settled) return;
            settled = true;
            clearTimeout(timer);
            worker.terminate().catch(() => {});
            fn(value);
        };
        const worker = new Worker(REGEX_WORKER_PATH, {
            workerData: { pattern, flags, text },
            resourceLimits: { maxOldGenerationSizeMb: 64, maxYoungGenerationSizeMb: 16 },
        });
        const timer = setTimeout(() => {
            done(reject, new Error(`Regex timeout (${timeoutMs / 1000} detik) — pola terlalu kompleks untuk teks ini`));
        }, timeoutMs);
        if (timer.unref) timer.unref();
        worker.once('message', (msg) => {
            if (msg && msg.error) done(reject, new Error(msg.error));
            else done(resolve, msg);
        });
        worker.once('error', (err) => done(reject, err));
        worker.once('exit', (code) => {
            if (code !== 0) done(reject, new Error(`Regex worker berhenti dengan kode ${code}`));
        });
    });
}

module.exports = (ctx) => {
    const { fs, path, os, axios, chromium, cheerio, dns, crypto, tls, QRCode, sharp, Tesseract, whoisJson, cfg, store, assertPublicHttpUrl, assertPublicHostname, safeHttpAgent, safeHttpsAgent, fileUrl, fileSizeMb, validHttpUrl, tempFile, isYouTubeUrl, youtubeMetadata, youtubeAudioDownload, youtubeVideoDownload, runCommand, downloadToFile, shouldUseExternalBrowserFallback, safeText, baseOrigin, fetchTextLimited, parseColor, simpleMinify, requestWithSafeRedirects } = ctx;
async function handleUuid(job) {
    const { count = 1 } = job.payload;
    const n = Math.max(1, Math.min(50, Number(count) || 1));
    return { uuids: Array.from({ length: n }, () => crypto.randomUUID()) };
}

async function handleBase64(job) {
    const { mode = 'encode', text = '' } = job.payload;
    const input = safeText(text, 200000);
    if (mode === 'decode') return { mode, output: Buffer.from(input, 'base64').toString('utf8') };
    return { mode: 'encode', output: Buffer.from(input, 'utf8').toString('base64') };
}

async function handleUrlcode(job) {
    const { mode = 'encode', text = '' } = job.payload;
    const input = safeText(text, 200000);
    if (mode === 'decode') return { mode, output: decodeURIComponent(input.replace(/\+/g, ' ')) };
    return { mode: 'encode', output: encodeURIComponent(input) };
}

async function handleJsonfmt(job) {
    const { text = '', minify = false } = job.payload;
    const obj = JSON.parse(safeText(text, 500000));
    return { output: minify ? JSON.stringify(obj) : JSON.stringify(obj, null, 2) };
}

async function handleRegex(job) {
    const { pattern, flags = 'gi', text = '' } = job.payload;
    if (!pattern) throw new Error('pattern wajib diisi');
    if (String(pattern).length > MAX_PATTERN_LEN) throw new Error(`pattern terlalu panjang (maks ${MAX_PATTERN_LEN} karakter)`);
    const allowed = String(flags).replace(/[^gimsuyd]/g, '');
    const finalFlags = allowed.includes('g') ? allowed : allowed + 'g';
    const input = safeText(text, 200000);
    // Dijalankan di worker thread + timeout (lihat runRegexIsolated di atas).
    // Bentuk hasil sama seperti sebelumnya: { pattern, flags, count, matches }.
    return runRegexIsolated(String(pattern), finalFlags, input);
}

async function handleColor(job) {
    const c = parseColor(job.payload.color);
    const shade = (delta) => {
        const clamp = x => Math.max(0, Math.min(255, Math.round(x)));
        return '#' + [clamp(c.r + delta), clamp(c.g + delta), clamp(c.b + delta)].map(x=>x.toString(16).padStart(2,'0')).join('');
    };
    return { ...c, lighter: shade(35), darker: shade(-35), contrastText: c.text };
}

async function handleTimestamp(job) {
    const { value } = job.payload;
    let d;
    if (!value) d = new Date();
    else if (/^\d+$/.test(String(value))) {
        const n = Number(value); d = new Date(n < 100000000000 ? n * 1000 : n);
    } else d = new Date(value);
    if (Number.isNaN(d.getTime())) throw new Error('timestamp/date tidak valid');
    return { unix: Math.floor(d.getTime()/1000), ms: d.getTime(), iso: d.toISOString(), utc: d.toUTCString(), local: d.toString() };
}

async function handleSlugify(job) {
    const { text = '' } = job.payload;
    const out = safeText(text, 200000).normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
    return { slug: out };
}

async function handlePassword(job) {
    const { length = 24, count = 5 } = job.payload;
    const len = Math.max(8, Math.min(128, Number(length) || 24));
    const n = Math.max(1, Math.min(20, Number(count) || 5));
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%^&*_-+=';
    const passwords = [];
    for (let i=0;i<n;i++) {
        let p = '';
        // Rejection sampling: hindari bias modulo (256 % chars.length !== 0).
        const limit = Math.floor(256 / chars.length) * chars.length;
        while (p.length < len) {
            const bytes = crypto.randomBytes(len - p.length);
            for (const b of bytes) {
                if (b < limit) p += chars[b % chars.length];
                if (p.length >= len) break;
            }
        }
        passwords.push(p);
    }
    return { length: len, count: n, passwords };
}

async function handleHeaders(job) {
    const { url } = job.payload;
    const safeUrl = await assertPublicHttpUrl(url, 'url');
    const res = await axios.get(safeUrl, {
        timeout: 20000,
        maxRedirects: 0,
        maxContentLength: 5 * 1024 * 1024,
        maxBodyLength: 5 * 1024 * 1024,
        validateStatus: () => true,
        headers: { 'User-Agent': 'Mozilla/5.0 bunnyjellycatWorker/headers' },
        ...(safeHttpAgent ? { httpAgent: safeHttpAgent } : {}),
        ...(safeHttpsAgent ? { httpsAgent: safeHttpsAgent } : {}),
        ...(job.signal ? { signal: job.signal } : {}),
    });
    return { url, finalUrl: safeUrl, status: res.status, headers: res.headers };
}

async function handleRedirects(job) {
    const { url } = job.payload;
    let current = await assertPublicHttpUrl(url, 'url');
    const chain = [];
    for (let i=0;i<10;i++) {
        if (job.signal && job.signal.aborted) throw new Error('Job dibatalkan');
        const res = await axios.get(current, {
            timeout: 15000,
            maxRedirects: 0,
            maxContentLength: 5 * 1024 * 1024,
            maxBodyLength: 5 * 1024 * 1024,
            validateStatus: () => true,
            headers: { 'User-Agent': 'Mozilla/5.0 bunnyjellycatWorker/redirects' },
            ...(safeHttpAgent ? { httpAgent: safeHttpAgent } : {}),
            ...(safeHttpsAgent ? { httpsAgent: safeHttpsAgent } : {}),
            ...(job.signal ? { signal: job.signal } : {}),
        });
        const loc = res.headers.location;
        chain.push({ url: current, status: res.status, location: loc || null });
        if (!loc || res.status < 300 || res.status >= 400) break;
        const nextUrl = new URL(loc, current).toString();
        current = await assertPublicHttpUrl(nextUrl, 'redirect location');
    }
    return { start: url, final: chain[chain.length-1]?.url, hops: chain.length - 1, chain };
}

async function handleSslcert(job) {
    const { domain } = job.payload;
    const rawHost = String(domain || '').replace(/^https?:\/\//,'').split('/')[0].split(':')[0];
    if (!rawHost) throw new Error('domain wajib diisi');
    const host = await assertPublicHostname(rawHost, 'domain');
    return await new Promise((resolve, reject) => {
        const socket = tls.connect({ host, port: 443, servername: host, timeout: 15000 }, () => {
            const cert = socket.getPeerCertificate(true);
            socket.end();
            resolve({ domain: host, subject: cert.subject, issuer: cert.issuer, validFrom: cert.valid_from, validTo: cert.valid_to, fingerprint256: cert.fingerprint256, subjectAltName: cert.subjectaltname });
        });
        socket.on('error', reject); socket.on('timeout', () => { socket.destroy(); reject(new Error('SSL timeout')); });
    });
}

async function handleOg(job) {
    const { url } = job.payload;
    const { status, data, finalUrl } = await fetchTextLimited(url, undefined, undefined, job.signal);
    const $ = cheerio.load(data);
    const meta = {};
    $('meta').each((_, el) => {
        const key = ($(el).attr('property') || $(el).attr('name') || '').toLowerCase();
        const val = $(el).attr('content');
        if (key && val && /^(og:|twitter:|description|keywords)/.test(key)) meta[key] = val;
    });
    return { url, finalUrl, status, title: $('title').first().text().trim(), meta };
}

async function handleFavicon(job) {
    const { url } = job.payload;
    const { data, finalUrl } = await fetchTextLimited(url, undefined, undefined, job.signal);
    const $ = cheerio.load(data);
    const icons = [];
    $('link[rel]').each((_, el) => {
        const rel = String($(el).attr('rel') || '').toLowerCase();
        if (rel.includes('icon') || rel.includes('apple-touch-icon')) {
            const href = $(el).attr('href');
            if (href) {
                try {
                    icons.push({ rel, sizes: $(el).attr('sizes') || null, href: new URL(href, finalUrl).toString() });
                } catch {}
            }
        }
    });
    icons.push({ rel: 'default', sizes: null, href: new URL('/favicon.ico', finalUrl).toString() });
    return { url, finalUrl, icons: icons.slice(0, 20) };
}

async function handleSitemap(job) {
    const { url } = job.payload;
    const origin = baseOrigin(url);
    const sitemapUrl = new URL('/sitemap.xml', origin).toString();
    const { status, data } = await fetchTextLimited(sitemapUrl, 1024*1024*5, undefined, job.signal);
    const urls = [...data.matchAll(/<loc>\s*([^<]+)\s*<\/loc>/gi)].map(m => m[1].trim()).slice(0, 100);
    return { sitemapUrl, status, count: urls.length, urls };
}

async function handleRss(job) {
    const { url } = job.payload;
    const { status, data, finalUrl } = await fetchTextLimited(url, 1024*1024*5, undefined, job.signal);
    const $ = cheerio.load(data, { xmlMode: /<rss|<feed/i.test(data) });
    const items = [];
    $('item, entry').slice(0, 25).each((_, el) => {
        const e = $(el);
        items.push({ title: e.find('title').first().text().trim(), link: e.find('link').first().attr('href') || e.find('link').first().text().trim(), date: e.find('pubDate, updated, published').first().text().trim() });
    });
    return { url, finalUrl, status, title: $('channel > title, feed > title').first().text().trim(), count: items.length, items };
}

async function handleMinify(job) {
    const { kind = 'text', text, url } = job.payload;
    let content = text;
    if (!content && url) content = (await fetchTextLimited(url, 1024*1024*5, undefined, job.signal)).data;
    if (!content) throw new Error('text atau url wajib diisi');
    const output = simpleMinify(kind, content);
    return { kind, before: String(content).length, after: output.length, saved: String(content).length - output.length, output: output.slice(0, 4000) };
}

async function handleDiff(job) {
    const { a = '', b = '' } = job.payload;
    const aa = safeText(a, 100000).split(/\r?\n/);
    const bb = safeText(b, 100000).split(/\r?\n/);
    const max = Math.max(aa.length, bb.length);
    const changes = [];
    for (let i=0;i<max && changes.length<80;i++) {
        if ((aa[i] || '') !== (bb[i] || '')) changes.push({ line: i+1, before: aa[i] || '', after: bb[i] || '' });
    }
    return { linesA: aa.length, linesB: bb.length, changed: changes.length, changes };
}

async function handleMime(job) {
    const { url } = job.payload;
    const res = await requestWithSafeRedirects({
        url,
        method: 'HEAD',
        timeout: 15000,
        maxRedirects: 5,
        validateStatus: () => true,
        headers: { 'User-Agent': 'Mozilla/5.0 bunnyjellycatWorker/mime' },
        label: 'url',
        signal: job.signal,
    });
    return { url, finalUrl: res.finalUrl || url, status: res.status, contentType: res.headers['content-type'] || null, contentLength: res.headers['content-length'] ? Number(res.headers['content-length']) : null, lastModified: res.headers['last-modified'] || null, etag: res.headers.etag || null };
}

async function handleExtractEmails(job) {
    const { text, url } = job.payload;
    let content = text;
    if (!content && url) content = (await fetchTextLimited(url, 1024*1024*3, undefined, job.signal)).data;
    if (!content) throw new Error('text atau url wajib diisi');
    const bounded = safeText(content, 200_000);
    const emails = [...new Set(bounded.match(/[A-Z0-9._%+-]{1,64}@(?:[A-Z0-9-]{1,63}\.)+[A-Z]{2,24}/gi) || [])].slice(0, 100);
    return { count: emails.length, emails };
}

async function handleWordfreq(job) {
    const { text, url, limit = 30 } = job.payload;
    let content = text;
    if (!content && url) {
        const res = await fetchTextLimited(url, 1024*1024*3, undefined, job.signal);
        const $ = cheerio.load(res.data); $('script,style,noscript').remove(); content = $('body').text();
    }
    const words = String(content || '').toLowerCase().match(/[\p{L}\p{N}_'-]{3,}/gu) || [];
    const freq = new Map(); for (const w of words) freq.set(w, (freq.get(w)||0)+1);
    return { total: words.length, top: [...freq.entries()].sort((a,b)=>b[1]-a[1]).slice(0, Math.max(1, Math.min(100, Number(limit)||30))).map(([word,count])=>({word,count})) };
}

async function handleRobotsCheck(job) {
    const { url, path: targetPath = '/', userAgent = '*' } = job.payload;
    const origin = baseOrigin(url);
    const robotsUrl = new URL('/robots.txt', origin).toString();
    const { status, data } = await fetchTextLimited(robotsUrl, 1024*1024, undefined, job.signal);
    const lines = data.split(/\r?\n/).map(l=>l.trim()).filter(l=>l && !l.startsWith('#'));
    let applies = false, disallows = [];
    for (const line of lines) {
        const [k, ...rest] = line.split(':'); const key = String(k).toLowerCase(); const val = rest.join(':').trim();
        if (key === 'user-agent') applies = (val === '*' || val.toLowerCase() === String(userAgent).toLowerCase());
        if (applies && key === 'disallow' && val) disallows.push(val);
    }
    const blockedBy = disallows.find(p => targetPath.startsWith(p));
    return { robotsUrl, status, path: targetPath, allowed: !blockedBy, blockedBy: blockedBy || null, disallowCount: disallows.length };
}

    return { handleUuid, handleBase64, handleUrlcode, handleJsonfmt, handleRegex, handleColor, handleTimestamp, handleSlugify, handlePassword, handleHeaders, handleRedirects, handleSslcert, handleOg, handleFavicon, handleSitemap, handleRss, handleMinify, handleDiff, handleMime, handleExtractEmails, handleWordfreq, handleRobotsCheck };
};
