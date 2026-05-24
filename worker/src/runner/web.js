module.exports = (ctx) => {
    const { fs, path, os, axios, chromium, cheerio, dns, crypto, tls, QRCode, sharp, Tesseract, whoisJson, cfg, store, assertPublicHttpUrl, assertPublicHostname, guardPlaywrightRoute, requestWithSafeRedirects, fileUrl, fileSizeMb, validHttpUrl, tempFile, isYtDlpMissing, isYouTubeUrl, youtubeMetadata, youtubeAudioDownload, youtubeVideoDownload, runCommand, downloadToFile, shouldUseExternalBrowserFallback, safeText, baseOrigin, fetchTextLimited, parseColor, simpleMinify } = ctx;

async function handleScrape(job) {
    const { url, selector = null } = job.payload;
    const { status, data, finalUrl } = await fetchTextLimited(url, 1024 * 1024 * 5, 30_000);
    const $ = cheerio.load(data);
    $('script, style, noscript, iframe').remove();
    const title = $('title').first().text().trim() || null;
    const description = $("meta[name='description']").attr('content') || null;
    const image = $("meta[property='og:image']").attr('content') || null;
    const canonical = $("link[rel='canonical']").attr('href') || null;
    const links = [];
    $('a[href]').slice(0, 50).each((_, el) => {
        const href = $(el).attr('href');
        const text = $(el).text().trim().replace(/\s+/g, ' ').slice(0, 150);
        if (href && text) links.push({ text, href });
    });
    let selected = null;
    if (selector) {
        selected = [];
        $(selector).each((_, el) => selected.push($(el).text().trim().replace(/\s+/g, ' ').slice(0, 500)));
    }
    const bodyText = $('body').text().replace(/\s+/g, ' ').trim().slice(0, 5_000);
    return { url, finalUrl, status, title, description, image, canonical, links, selected, bodyText };
}

async function handleQr(job) {
    const { text, size = 300 } = job.payload;
    if (!text) throw new Error('text wajib diisi');
    const fileName = `${job.id}_qr.png`;
    const outputPath = path.join(cfg.OUTPUT_DIR, fileName);
    store.addLog(job.id, 'Generating QR code via npm qrcode...');
    await QRCode.toFile(outputPath, text, {
        type: 'png',
        width: Math.max(128, Math.min(2048, Number(size) || 300)),
        margin: 2,
        errorCorrectionLevel: 'M',
    });
    if (!fs.existsSync(outputPath)) throw new Error('QR code gagal dibuat');
    return { fileName, fileUrl: fileUrl(fileName), sizeMb: fileSizeMb(outputPath), text };
}

async function handlePdf(job) {
    const { url, width = 1366, height = 768 } = job.payload;
    const safeUrl = await assertPublicHttpUrl(url, 'url');
    const fileName = `${job.id}.pdf`;
    const outputPath = path.join(cfg.OUTPUT_DIR, fileName);
    let browser = null;
    let context = null;
    try {
        browser = await chromium.launch({ headless: true, args: ['--no-sandbox', '--disable-setuid-sandbox', '--disable-dev-shm-usage'] });
        context = await browser.newContext({ viewport: { width: Number(width) || 1366, height: Number(height) || 768 } });
        await context.route('**/*', (route) => guardPlaywrightRoute(route, job.id));
        const page = await context.newPage();
        store.addLog(job.id, `Navigating to ${safeUrl}`);
        await page.goto(safeUrl, { waitUntil: 'domcontentloaded', timeout: 45_000 });
        await page.pdf({ path: outputPath, format: 'A4', printBackground: true });
        store.addLog(job.id, 'PDF saved');
    } catch (err) {
        if (shouldUseExternalBrowserFallback(err)) {
            throw new Error('PDF butuh dependency Chromium OS di Docker image. Screenshot tetap jalan via fallback external; PDF perlu custom image/apt deps. Detail: ' + err.message);
        }
        throw err;
    } finally {
        try { if (context) await context.close(); } catch {}
        try { if (browser) await browser.close(); } catch {}
    }
    if (!fs.existsSync(outputPath)) throw new Error('File PDF tidak ditemukan');
    return { fileName, fileUrl: fileUrl(fileName), sizeMb: fileSizeMb(outputPath) };
}

async function handleImginfo(job) {
    const { url } = job.payload;
    const tmpImg = tempFile('img');
    store.addLog(job.id, 'Downloading image...');
    await downloadToFile(url, tmpImg, 60_000);
    try {
        const meta = await sharp(tmpImg).metadata();
        const st = fs.statSync(tmpImg);
        return {
            url,
            sizeMb: Number((st.size / 1024 / 1024).toFixed(2)),
            format: meta.format || null,
            width: meta.width,
            height: meta.height,
            space: meta.space,
            channels: meta.channels,
            depth: meta.depth,
            density: meta.density || null,
            hasAlpha: Boolean(meta.hasAlpha),
            pages: meta.pages || null,
        };
    } finally { try { fs.unlinkSync(tmpImg); } catch {} }
}

async function handleOcr(job) {
    const { url, lang = 'eng' } = job.payload;
    const tmpImg = tempFile('png');
    store.addLog(job.id, 'Downloading image for OCR...');
    await downloadToFile(url, tmpImg, 60_000);
    store.addLog(job.id, `Running OCR via tesseract.js (lang: ${lang})...`);
    try {
        const result = await Tesseract.recognize(tmpImg, lang, { logger: m => { if (m && m.status) store.addLog(job.id, `[ocr] ${m.status}`); } });
        const text = (result?.data?.text || '').trim();
        if (!text) throw new Error('OCR tidak menghasilkan teks apapun');
        return { url, lang, text, charCount: text.length };
    } finally { try { fs.unlinkSync(tmpImg); } catch {} }
}

async function handleIplookup(job) {
    const { target } = job.payload;
    if (!target) throw new Error('target wajib diisi (IP atau domain)');
    store.addLog(job.id, `Looking up ${target}...`);
    let ip = target;
    const isIp = /^\d{1,3}(\.\d{1,3}){3}$/.test(target) || /^[0-9a-f:]+$/i.test(target);
    if (!isIp) {
        try { const a = await dns.lookup(target); ip = a.address; } catch { throw new Error(`Gagal resolve domain: ${target}`); }
    }
    const geoRes = await axios.get(`http://ip-api.com/json/${ip}?fields=status,message,country,countryCode,region,regionName,city,zip,lat,lon,timezone,isp,org,as,query`, { timeout: 10_000 });
    const geo = geoRes.data;
    if (geo.status === 'fail') throw new Error(geo.message || 'Lookup gagal');
    return { query: target, ip: geo.query, country: geo.country, countryCode: geo.countryCode, region: geo.regionName, city: geo.city, zip: geo.zip, lat: geo.lat, lon: geo.lon, timezone: geo.timezone, isp: geo.isp, org: geo.org, as: geo.as };
}

async function handleWhois(job) {
    const { target } = job.payload;
    if (!target) throw new Error('target wajib diisi');
    store.addLog(job.id, `WHOIS ${target} via whois-json...`);
    const data = await whoisJson(target);
    const pick = (...keys) => {
        for (const k of keys) if (data && data[k] != null) return data[k];
        return null;
    };
    return {
        target,
        registrar: pick('registrar', 'Registrar', 'registrarName'),
        createdDate: pick('creationDate', 'createdDate', 'created', 'Creation Date'),
        expiryDate: pick('registryExpiryDate', 'expirationDate', 'expiryDate', 'Registry Expiry Date'),
        updatedDate: pick('updatedDate', 'Updated Date'),
        nameServers: pick('nameServer', 'nameServers', 'Name Server') || [],
        status: pick('domainStatus', 'status', 'Domain Status'),
        registrantOrg: pick('registrantOrganization', 'org', 'Registrant Organization'),
        raw: JSON.stringify(data, null, 2).slice(0, 3000),
    };
}

async function handleDns(job) {
    const { domain, types = ['A', 'AAAA', 'MX', 'TXT', 'NS', 'CNAME'] } = job.payload;
    if (!domain) throw new Error('domain wajib diisi');
    store.addLog(job.id, `DNS lookup for ${domain}...`);
    const results = {};
    const typeList = Array.isArray(types) ? types : [types];
    await Promise.allSettled(typeList.map(async (type) => {
        try {
            let rec;
            switch (type) {
                case 'A':     rec = await dns.resolve4(domain); break;
                case 'AAAA':  rec = await dns.resolve6(domain); break;
                case 'MX':    rec = await dns.resolveMx(domain); break;
                case 'TXT':   rec = await dns.resolveTxt(domain); break;
                case 'NS':    rec = await dns.resolveNs(domain); break;
                case 'CNAME': rec = await dns.resolveCname(domain); break;
                case 'SOA':   rec = await dns.resolveSoa(domain); break;
                default:      rec = null;
            }
            if (rec !== null) results[type] = rec;
        } catch { results[type] = null; }
    }));
    return { domain, records: results };
}

async function handleHttpcheck(job) {
    const { url, method = 'GET', timeoutMs = 15000 } = job.payload;
    const started = Date.now();
    let resp;
    try {
        resp = await requestWithSafeRedirects({
            url,
            method: String(method).toUpperCase() === 'HEAD' ? 'HEAD' : 'GET',
            timeout: Math.min(Number(timeoutMs) || 15000, 30000),
            maxRedirects: 5,
            validateStatus: () => true,
            maxContentLength: 1024 * 1024 * 2,
            headers: { 'User-Agent': 'Mozilla/5.0 HymnWorker/2.2 httpcheck' },
            label: 'url',
        });
    } catch (err) {
        return { url, ok: false, error: err.message, responseMs: Date.now() - started };
    }
    const headers = resp.headers || {};
    let title = null;
    const ct = String(headers['content-type'] || '');
    if (typeof resp.data === 'string' && ct.includes('text/html')) {
        try { title = cheerio.load(resp.data)('title').first().text().trim().slice(0, 160) || null; } catch {}
    }
    const securityHeaders = {
        hsts: Boolean(headers['strict-transport-security']),
        csp: Boolean(headers['content-security-policy']),
        xFrameOptions: Boolean(headers['x-frame-options']),
        xContentTypeOptions: Boolean(headers['x-content-type-options']),
        referrerPolicy: Boolean(headers['referrer-policy']),
        permissionsPolicy: Boolean(headers['permissions-policy']),
    };
    const score = Object.values(securityHeaders).filter(Boolean).length;
    return {
        url,
        finalUrl: resp.finalUrl || url,
        ok: resp.status >= 200 && resp.status < 400,
        status: resp.status,
        statusText: resp.statusText,
        responseMs: Date.now() - started,
        contentType: headers['content-type'] || null,
        contentLength: headers['content-length'] || null,
        server: headers.server || null,
        poweredBy: headers['x-powered-by'] || null,
        cacheControl: headers['cache-control'] || null,
        title,
        redirects: (resp.redirectChain || []).filter(x => x.location),
        securityScore: `${score}/6`,
        securityHeaders,
    };
}

async function handleExtractlinks(job) {
    const { url, limit = 80 } = job.payload;
    const { data, finalUrl } = await fetchTextLimited(url, 1024 * 1024 * 5, 20_000);
    const base = new URL(finalUrl || url);
    const $ = cheerio.load(data);
    const seen = new Set();
    const links = [];
    $('a[href]').each((_, el) => {
        if (links.length >= Math.min(Number(limit) || 80, 200)) return;
        const raw = $(el).attr('href');
        if (!raw || raw.startsWith('javascript:') || raw.startsWith('mailto:') || raw.startsWith('tel:')) return;
        let href;
        try { href = new URL(raw, base).toString(); } catch { return; }
        if (seen.has(href)) return;
        seen.add(href);
        const u = new URL(href);
        links.push({
            text: $(el).text().trim().replace(/\s+/g, ' ').slice(0, 120) || null,
            href,
            internal: u.hostname === base.hostname,
        });
    });
    return { url, finalUrl, count: links.length, internal: links.filter(l => l.internal).length, external: links.filter(l => !l.internal).length, links };
}

async function handleHash(job) {
    const crypto = require('crypto');
    const { text, url, maxMb = 20 } = job.payload;
    let buf;
    let source;
    if (url) {
        const resp = await requestWithSafeRedirects({
            url,
            method: 'GET',
            responseType: 'arraybuffer',
            timeout: 30_000,
            maxRedirects: 5,
            maxContentLength: Math.min(Number(maxMb) || 20, 100) * 1024 * 1024,
            headers: { 'User-Agent': 'Mozilla/5.0 HymnWorker/2.2 hash' },
            label: 'url',
        });
        buf = Buffer.from(resp.data);
        source = resp.finalUrl || url;
    } else if (text != null) {
        buf = Buffer.from(String(text));
        source = 'text';
    } else {
        throw new Error('text atau url wajib diisi');
    }
    return {
        source,
        bytes: buf.length,
        md5: crypto.createHash('md5').update(buf).digest('hex'),
        sha1: crypto.createHash('sha1').update(buf).digest('hex'),
        sha256: crypto.createHash('sha256').update(buf).digest('hex'),
    };
}

async function handleRobots(job) {
    const { url } = job.payload;
    const safeUrl = await assertPublicHttpUrl(url, 'url');
    const u = new URL(safeUrl);
    const robotsUrl = `${u.protocol}//${u.host}/robots.txt`;
    const sitemapGuesses = [`${u.protocol}//${u.host}/sitemap.xml`];
    let text = '';
    try {
        const res = await fetchTextLimited(robotsUrl, 1024 * 1024, 15_000);
        if (res.status >= 400) return { url, robotsUrl, found: false, status: res.status, sitemaps: sitemapGuesses };
        text = String(res.data || '');
    } catch (err) {
        return { url, robotsUrl, found: false, error: err.message, sitemaps: sitemapGuesses };
    }
    const sitemaps = [...text.matchAll(/^\s*Sitemap:\s*(.+)$/gim)].map(m => m[1].trim());
    const disallow = [...text.matchAll(/^\s*Disallow:\s*(.*)$/gim)].map(m => m[1].trim()).filter(Boolean).slice(0, 50);
    return { url, robotsUrl, found: true, bytes: Buffer.byteLength(text), sitemaps: sitemaps.length ? sitemaps : sitemapGuesses, disallowCount: disallow.length, disallow, preview: text.slice(0, 3000) };
}

async function handleTextstats(job) {
    const { text, url } = job.payload;
    let content = text;
    if (!content && url) {
        const res = await fetchTextLimited(url, 1024 * 1024 * 3, 20_000);
        const $ = cheerio.load(res.data);
        $('script, style, noscript').remove();
        content = $('body').text();
    }
    if (!content) throw new Error('text atau url wajib diisi');
    const normalized = String(content).replace(/\s+/g, ' ').trim();
    const words = normalized.match(/[\p{L}\p{N}_'-]+/gu) || [];
    const freq = new Map();
    for (const w of words.map(x => x.toLowerCase()).filter(x => x.length > 2)) freq.set(w, (freq.get(w) || 0) + 1);
    const topWords = [...freq.entries()].sort((a,b)=>b[1]-a[1]).slice(0, 20).map(([word,count])=>({word,count}));
    return { chars: String(content).length, charsNoSpaces: String(content).replace(/\s/g,'').length, words: words.length, lines: String(content).split(/\r?\n/).length, topWords, preview: normalized.slice(0, 1000) };
}

    return { handleScrape, handleQr, handlePdf, handleImginfo, handleOcr, handleIplookup, handleWhois, handleDns, handleHttpcheck, handleExtractlinks, handleHash, handleRobots, handleTextstats };
};
