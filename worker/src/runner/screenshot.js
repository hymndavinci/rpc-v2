module.exports = (ctx) => {
    const { fs, path, os, crypto, sharp, getSharp, chromium, getChromium, cfg, store, validHttpUrl, assertPublicHttpUrl, fetchRouteWithSafeRedirects, fulfillRouteWithSafeRedirects, guardPlaywrightRoute, fileUrl, fileSizeMb, downloadToFile, acquireBrowser } = ctx;
    const resolveSharp = () => (typeof getSharp === 'function' ? getSharp() : sharp);
    const resolveChromium = () => (typeof getChromium === 'function' ? getChromium() : chromium);
    let imageCacheTmpCounter = 0;

async function assertValidImageFile(filePath, label = 'screenshot') {
    if (!fs.existsSync(filePath)) throw new Error(`${label} tidak membuat file output`);
    const size = fs.statSync(filePath).size;
    if (size < 1024) throw new Error(`${label} output invalid/kekecilan (${size} bytes)`);

    let meta;
    try {
        meta = await resolveSharp()(filePath).metadata();
    } catch (err) {
        throw new Error(`${label} output bukan image valid: ${err.message}`);
    }

    if (!meta || !meta.width || !meta.height || !['png', 'jpeg', 'jpg', 'webp'].includes(String(meta.format || '').toLowerCase())) {
        throw new Error(`${label} output bukan PNG/JPEG/WEBP valid`);
    }

    return meta;
}

async function normalizeImageToPng(inputPath, outputPath) {
    await assertValidImageFile(inputPath, 'external screenshot');
    const tmpOut = `${outputPath}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.png`;
    let moved = false;
    try {
        await resolveSharp()(inputPath)
            .rotate()
            .png({ compressionLevel: 9, adaptiveFiltering: true })
            .toFile(tmpOut);
        await assertValidImageFile(tmpOut, 'normalized screenshot');
        fs.renameSync(tmpOut, outputPath);
        moved = true;
    } finally {
        if (!moved) {
            try { fs.rmSync(tmpOut, { force: true, maxRetries: 3, retryDelay: 100 }); } catch {}
        }
    }
}

function shouldUseExternalBrowserFallback(err) {
    const msg = (err && (err.stack || err.message || String(err))) || '';
    return /Executable doesn't exist|install.*browser|shared libraries|libatk|libnss|libx11|libxcomposite|libxdamage|exitCode=127|cannot open shared object file/i.test(msg);
}

function truthyEnv(name, fallback = false) {
    const raw = process.env[name];
    if (raw == null || raw === '') return fallback;
    return /^(1|true|yes|on)$/i.test(String(raw));
}

function addScreenshotCacheBust(inputUrl) {
    const u = new URL(inputUrl);
    u.searchParams.set('__bjc_ss_cache_bust', `${Date.now()}_${Math.random().toString(36).slice(2)}`);
    return u.toString();
}

async function externalScreenshot(job, outputPath, url, width, height, cacheBust = false) {
    const w = Math.max(320, Math.min(1920, Number(width) || 1366));
    const h = Math.max(240, Math.min(3000, Number(height) || 768));
    const targetUrl = cacheBust ? addScreenshotCacheBust(url) : url;
    const encodedTarget = encodeURIComponent(targetUrl);
    const services = [
        `https://image.thum.io/get/width/${w}/crop/${h}/wait/10/noanimate/${targetUrl}`,
        `https://mini.s-shot.ru/${w}x${h}/PNG/${encodedTarget}`,
    ];

    let lastErr = null;
    for (const serviceUrl of services) {
        const tmpPath = `${outputPath}.${Date.now()}.${Math.random().toString(36).slice(2)}.download`;
        try {
            store.addLog(job.id, `External screenshot fallback: ${new URL(serviceUrl).hostname}`);
            try { if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath); } catch {}
            await downloadToFile(serviceUrl, tmpPath, 120_000, job.signal);
            await normalizeImageToPng(tmpPath, outputPath);
            await assertValidImageFile(outputPath, 'external screenshot');
            return;
        } catch (err) {
            lastErr = err;
            try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
            try { if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath); } catch {}
            store.addLog(job.id, `Fallback failed: ${err.message}`);
        } finally {
            try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
        }
    }
    throw lastErr || new Error('External screenshot fallback gagal');
}

async function waitForFonts(page, jobId) {
    try {
        await page.evaluate(async () => {
            if (document.fonts && document.fonts.ready) await document.fonts.ready;
        });
        store.addLog(jobId, 'Fonts ready.');
    } catch (err) {
        store.addLog(jobId, `Font wait skipped: ${err.message}`);
    }
}

async function autoScrollForLazyLoad(page, jobId) {
    try {
        await page.evaluate(async () => {
            await new Promise((resolve) => {
                let total = 0;
                const step = Math.max(250, Math.floor(window.innerHeight * 0.75));
                const max = Math.min(document.body?.scrollHeight || 0, 6000);
                const timer = setInterval(() => {
                    window.scrollBy(0, step);
                    total += step;
                    if (total >= max) {
                        clearInterval(timer);
                        window.scrollTo(0, 0);
                        setTimeout(resolve, 500);
                    }
                }, 180);
            });
        });
        store.addLog(jobId, 'Lazy-load scroll completed.');
    } catch (err) {
        store.addLog(jobId, `Lazy-load scroll skipped: ${err.message}`);
    }
}

function screenshotImageCacheDir() {
    return process.env.SS_IMAGE_CACHE_DIR || path.join(os.tmpdir(), 'bunnyjellycat-ss-image-cache');
}

function screenshotImageCacheTtlMs(value) {
    const n = Number(value != null ? value : (process.env.SS_IMAGE_CACHE_TTL_MS || 60000));
    if (!Number.isFinite(n)) return 60000;
    return Math.max(0, Math.min(10 * 60 * 1000, n));
}

function cacheKeyForUrl(url) {
    return crypto.createHash('sha256').update(String(url)).digest('hex');
}

function imageCachePaths(url) {
    const key = cacheKeyForUrl(url);
    const dir = screenshotImageCacheDir();
    return {
        key,
        dir,
        body: path.join(dir, `${key}.bin`),
        meta: path.join(dir, `${key}.json`),
    };
}

let lastImageCachePurge = 0;
function purgeExpiredImageCache(ttlMs, force = false) {
    if (!ttlMs) return;
    const now = Date.now();
    if (!force && now - lastImageCachePurge < 15_000) return;
    lastImageCachePurge = now;

    const dir = screenshotImageCacheDir();
    try { fs.mkdirSync(dir, { recursive: true }); } catch {}

    let files = [];
    try { files = fs.readdirSync(dir); } catch { return; }
    for (const f of files) {
        const p = path.join(dir, f);
        try {
            const st = fs.statSync(p);
            if (now - st.mtimeMs > ttlMs) fs.unlinkSync(p);
        } catch {}
    }
}

function scheduleImageCacheDelete(paths, ttlMs) {
    if (!ttlMs) return;
    setTimeout(() => {
        try {
            const now = Date.now();
            for (const p of [paths.body, paths.meta]) {
                if (!fs.existsSync(p)) continue;
                const st = fs.statSync(p);
                if (now - st.mtimeMs >= ttlMs - 1000) fs.unlinkSync(p);
            }
        } catch {}
    }, ttlMs + 1500).unref?.();
}

function safeImageResponseHeaders(contentType, ttlMs) {
    return {
        'content-type': contentType || 'application/octet-stream',
        'cache-control': `public, max-age=${Math.max(1, Math.floor(ttlMs / 1000))}`,
        'x-bunnyjellycat-ss-image-cache': 'minute-ttl',
    };
}

async function safeFetchImageWithRedirects(route, jobId, opts = {}) {
    const normalizedOpts = typeof opts === 'number' ? { timeout: opts } : (opts || {});
    if (typeof fetchRouteWithSafeRedirects === 'function') {
        return fetchRouteWithSafeRedirects(route, jobId, { maxRedirects: 5, timeout: 60_000, ...normalizedOpts });
    }
    // Standalone fallback if ctx did not supply fetchRouteWithSafeRedirects
    const req = route.request();
    const timeout = normalizedOpts.timeout ?? 60_000;
    const maxRedirects = normalizedOpts.maxRedirects ?? 5;
    let currentUrl = await assertPublicHttpUrl(normalizedOpts.url || req.url(), 'browser image request');
    let isFirstHop = true;
    for (let hop = 0; hop <= maxRedirects; hop++) {
        const fetchOpts = { timeout, maxRedirects: 0 };
        if (!isFirstHop || normalizedOpts.url) fetchOpts.url = currentUrl;
        if (isFirstHop && normalizedOpts.headers) fetchOpts.headers = normalizedOpts.headers;
        const response = await route.fetch(fetchOpts);
        const status = response.status();
        const headers = typeof response.headers === 'function' ? response.headers() : {};
        const loc = headers.location || headers.Location;
        if (status >= 300 && status < 400 && loc) {
            if (hop >= maxRedirects) {
                const err = new Error(`Terlalu banyak redirect gambar (${maxRedirects})`);
                err.blocked = true;
                throw err;
            }
            const nextUrl = new URL(loc, currentUrl).toString();
            try {
                currentUrl = await assertPublicHttpUrl(nextUrl, 'browser image redirect');
            } catch (err) {
                err.blocked = true;
                throw err;
            }
            isFirstHop = false;
            continue;
        }
        return { response, finalUrl: currentUrl };
    }
    const err = new Error('Redirect loop gambar tidak valid');
    err.blocked = true;
    throw err;
}

async function safeFulfillRoute(route, jobId, opts = {}) {
    if (typeof fulfillRouteWithSafeRedirects === 'function') {
        return fulfillRouteWithSafeRedirects(route, jobId, opts);
    }
    try {
        const { response } = await safeFetchImageWithRedirects(route, jobId, opts);
        return route.fulfill({ response }).catch(() => {});
    } catch (err) {
        if (store && jobId) store.addLog(jobId, `Browser route ${err.blocked ? 'blocked' : 'failed'}: ${err.message}`);
        return route.abort(err.blocked ? 'blockedbyclient' : 'failed').catch(() => {});
    }
}

async function routeImageWithMinuteCache(route, jobId, ttlMs) {
    const req = route.request();
    const url = req.url();
    if (/^(about|data|blob):/i.test(url)) return route.continue().catch(() => {});

    if (!ttlMs || req.method() !== 'GET' || req.resourceType() !== 'image') {
        return safeFulfillRoute(route, jobId);
    }

    purgeExpiredImageCache(ttlMs);
    const paths = imageCachePaths(url);
    const now = Date.now();

    try { fs.mkdirSync(paths.dir, { recursive: true }); } catch {}

    try {
        if (fs.existsSync(paths.body) && fs.existsSync(paths.meta)) {
            const meta = JSON.parse(fs.readFileSync(paths.meta, 'utf8'));
            const age = now - Number(meta.savedAt || 0);
            if (age >= 0 && age <= ttlMs) {
                const body = fs.readFileSync(paths.body);
                if (body.length > 0) {
                    return route.fulfill({
                        status: Number(meta.status || 200),
                        headers: safeImageResponseHeaders(meta.contentType || 'image/png', ttlMs),
                        body,
                    }).catch(() => {});
                }
            }
        }
    } catch {}

    try {
        const { response } = await safeFetchImageWithRedirects(route, jobId, 60_000);
        const status = response.status();
        const headers = response.headers();
        const contentType = String(headers['content-type'] || headers['Content-Type'] || '');
        const body = await response.body();

        if (status >= 200 && status < 300 && /^image\//i.test(contentType) && body.length > 0 && body.length <= 15 * 1024 * 1024) {
            const suffix = `${process.pid}.${Date.now()}.${++imageCacheTmpCounter}.${Math.random().toString(36).slice(2, 8)}`;
            const tmpBody = `${paths.body}.${suffix}.tmp`;
            const tmpMeta = `${paths.meta}.${suffix}.tmp`;
            let bodyRenamed = false;
            let metaRenamed = false;
            try {
                fs.writeFileSync(tmpBody, body);
                fs.writeFileSync(tmpMeta, JSON.stringify({ status, contentType, savedAt: now }));
                fs.renameSync(tmpBody, paths.body);
                bodyRenamed = true;
                fs.renameSync(tmpMeta, paths.meta);
                metaRenamed = true;
                scheduleImageCacheDelete(paths, ttlMs);
            } finally {
                if (!bodyRenamed) { try { fs.unlinkSync(tmpBody); } catch {} }
                if (!metaRenamed) { try { fs.unlinkSync(tmpMeta); } catch {} }
            }
        }

        return route.fulfill({
            status,
            headers: safeImageResponseHeaders(contentType || 'application/octet-stream', ttlMs),
            body,
        }).catch(() => {});
    } catch (err) {
        if (store && jobId) store.addLog(jobId, `Image route ${err.blocked ? 'blocked' : 'failed'}: ${err.message}`);
        return route.abort(err.blocked ? 'blockedbyclient' : 'failed').catch(() => {});
    }
}

async function waitForMeaningfulPaint(page, jobId, timeoutMs = 10000) {
    try {
        await page.waitForFunction(() => {
            if (!document.body) return false;
            const ready = document.readyState === 'interactive' || document.readyState === 'complete';
            if (!ready) return false;

            const visible = Array.from(document.querySelectorAll('body *')).filter((el) => {
                const r = el.getBoundingClientRect();
                if (r.width < 8 || r.height < 8) return false;
                const cs = window.getComputedStyle(el);
                return cs.display !== 'none' && cs.visibility !== 'hidden' && Number(cs.opacity || 1) > 0.01;
            }).length;

            // For Next.js /_next/image, naturalWidth can be 0 while still loading via srcset.
            // Only check images that are in-viewport and have a concrete src (not placeholder).
            const imgs = Array.from(document.images || []).filter(img => {
                if (!img.currentSrc && !img.src) return false;
                if (/^data:/.test(img.src)) return false; // skip blur placeholders
                const r = img.getBoundingClientRect();
                return r.width > 0 && r.height > 0; // only visible images
            });
            const imagesReady = imgs.length === 0 || imgs.every(img => img.complete);
            return visible >= 3 && imagesReady;
        }, { timeout: timeoutMs });
        store.addLog(jobId, 'Meaningful paint ready.');
    } catch (err) {
        store.addLog(jobId, `Meaningful paint wait skipped: ${err.message}`);
    }
}

// Wait for Next.js (or similar SPA) to finish hydration.
// Checks __NEXT_DATA__ presence and that React has mounted at least one root.
async function waitForSpaHydration(page, jobId, timeoutMs = 15000) {
    try {
        const isNextJs = await page.evaluate(() => Boolean(window.__NEXT_DATA__)).catch(() => false);
        if (!isNextJs) return;

        store.addLog(jobId, 'Next.js detected — waiting for hydration...');
        await page.waitForFunction(() => {
            // Next.js sets __NEXT_DATA__ and mounts into #__next
            const root = document.getElementById('__next');
            if (!root) return false;
            // Check that children are actually rendered (not empty shell)
            return root.children.length > 0 && root.innerText.trim().length > 10;
        }, { timeout: timeoutMs });
        store.addLog(jobId, 'Next.js hydration complete.');
    } catch (err) {
        store.addLog(jobId, `SPA hydration wait skipped: ${err.message}`);
    }
}

// Clamp parameter dari payload (#5): delay tanpa batas atas sebelumnya bisa
// menahan 1 dari 2 slot worker selama berjam-jam (--delay 3600000); viewport
// tanpa clamp bisa meminta render raksasa. Ikuti pola handleQr (web.js).
function clampViewportWidth(value, fallback = 1366) {
    return Math.max(320, Math.min(1920, Number(value) || fallback));
}
function clampViewportHeight(value, fallback = 768) {
    return Math.max(240, Math.min(3000, Number(value) || fallback));
}
function clampDelayMs(value) {
    const n = Number(value);
    if (!Number.isFinite(n) || n <= 0) return 0;
    return Math.min(n, 15_000);
}

function throwIfCancelled(job) {
    if (job.signal && job.signal.aborted) {
        throw new Error('Job dibatalkan');
    }
    const current = store.get(job.id);
    if (current && (current.status === 'cancelled' || current.status === 'failed')) {
        throw new Error(current.status === 'failed' ? 'Job timeout atau gagal' : 'Job dibatalkan');
    }
}

async function handleScreenshot(job) {
    const pageCacheBustDefault = truthyEnv('SS_PAGE_CACHE_BUST', false);
    const hardNoCacheDefault = truthyEnv('SS_HARD_NOCACHE', false);
    const {
        url,
        fullPage = true,
        width = 1366,
        height = 768,
        waitFor = 'load',
        waitForSelector = null,
        // FIX: default dipangkas dari 5000 → 3000, bisa override via env
        delay = Number(process.env.SS_RENDER_DELAY || 3000),
        cacheBust = pageCacheBustDefault,
        noCache = hardNoCacheDefault,
        scroll = true,
        imageCacheTtl = Number(process.env.SS_IMAGE_CACHE_TTL_MS || 60000),
    } = job.payload;

    // #5: clamp di sini (bukan hanya di use-site) supaya nilai yang sama
    // dipakai konsisten oleh jalur Playwright maupun fallback external.
    const viewportWidth = clampViewportWidth(width);
    const viewportHeight = clampViewportHeight(height);
    const renderDelayMs = clampDelayMs(delay);

    if (!validHttpUrl(url)) throw new Error('URL tidak valid');
    const safeUrl = await assertPublicHttpUrl(url, 'url');

    const ttlMs = screenshotImageCacheTtlMs(imageCacheTtl);
    purgeExpiredImageCache(ttlMs, true);

    const fileName = `ss-${Date.now()}-${job.id}.png`;
    const outputPath = path.join(cfg.OUTPUT_DIR, fileName);
    try { if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath); } catch {}

    const targetUrl = cacheBust ? addScreenshotCacheBust(safeUrl) : safeUrl;

    const screenshotMode = String(process.env.SCREENSHOT_MODE || 'playwright').toLowerCase();
    const forceExternal = screenshotMode === 'external' && truthyEnv('SCREENSHOT_FORCE_EXTERNAL', false);

    // Fix: jangan paksa external service sebagai engine utama.
    // External API sering balikin 404/blank/slow. Playwright harus jadi jalur utama.
    // Kalau benar-benar mau paksa external, set SCREENSHOT_FORCE_EXTERNAL=true.
    if (screenshotMode === 'external' && !forceExternal) {
        store.addLog(job.id, 'SCREENSHOT_MODE=external ignored; Playwright dipakai sebagai engine utama. Set SCREENSHOT_FORCE_EXTERNAL=true kalau mau paksa external.');
    }

    if (forceExternal) {
        await externalScreenshot(job, outputPath, safeUrl, viewportWidth, viewportHeight, cacheBust);
        return { fileName, fileUrl: fileUrl(fileName), sizeMb: fileSizeMb(outputPath), engine: 'external-forced', cacheBust, imageCacheTtlMs: ttlMs };
    }

    let browser = null;
    let browserOwned = false;
    let context = null;
    try {
        // #23a: browser dipakai bersama (pool) bila tersedia; fallback ke
        // launch per job bila acquireBrowser tidak ada (ctx lama) atau pool
        // dimatikan via PLAYWRIGHT_SHARED_BROWSER=0.
        if (typeof acquireBrowser === 'function') {
            ({ browser, owned: browserOwned } = await acquireBrowser());
        } else {
            browser = await resolveChromium().launch({
                headless: true,
                args: [
                    '--no-sandbox',
                    '--disable-setuid-sandbox',
                    '--disable-dev-shm-usage',
                    '--font-render-hinting=none',
                ],
            });
            browserOwned = true;
        }
        throwIfCancelled(job);

        context = await browser.newContext({
            viewport: { width: viewportWidth, height: viewportHeight },
            deviceScaleFactor: 1,
            ignoreHTTPSErrors: true,
            bypassCSP: true,
            userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36 bunnyjellycatSS/2.1',
            extraHTTPHeaders: noCache ? {
                'Cache-Control': 'no-cache, no-store, must-revalidate',
                'Pragma': 'no-cache',
                'Expires': '0',
            } : {},
        });

        // #9: daftarkan context agar cancel/timeout bisa menutupnya (menutup
        // context membuat await Playwright yang menggantung langsung reject).
        store.registerBrowser(job.id, context);
        throwIfCancelled(job);

        // Intercept every browser request. This blocks redirect/subresource SSRF
        // and still keeps the screenshot image-cache/no-cache behavior intact.
        await context.route('**/*', async (route) => guardPlaywrightRoute(route, job.id, async (safeRoute) => {
            const req = safeRoute.request();
            const resourceType = req.resourceType();
            const reqUrl = req.url();

            if (/^(about|data|blob):/i.test(reqUrl)) {
                return safeRoute.continue().catch(() => {});
            }

            // For image resources: use local cache if TTL > 0, otherwise force fresh.
            if (resourceType === 'image') {
                if (ttlMs > 0 && !noCache) {
                    return routeImageWithMinuteCache(safeRoute, job.id, ttlMs);
                }

                let freshUrl = reqUrl;
                try {
                    const u = new URL(reqUrl);
                    u.searchParams.set('_cb', Date.now().toString(36));
                    freshUrl = await assertPublicHttpUrl(u.toString(), 'image cache-bust url');
                } catch (_) {
                    return safeRoute.abort('blockedbyclient').catch(() => {});
                }

                return safeFulfillRoute(safeRoute, job.id, {
                    url: freshUrl,
                    headers: {
                        ...req.headers(),
                        'Cache-Control': 'no-cache, no-store, must-revalidate',
                        'Pragma': 'no-cache',
                    },
                });
            }

            return safeFulfillRoute(safeRoute, job.id);
        }));

        const page = await context.newPage();
        page.setDefaultTimeout(45_000);
        page.setDefaultNavigationTimeout(60_000);

        await page.addInitScript(() => {
            window.__BJC_SCREENSHOT_TS__ = Date.now();
        });

        store.addLog(job.id, `Navigating screenshot URL...`);
        await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 60_000 });
        throwIfCancelled(job);

        // Inject CSS to kill CSS animations/transitions
        await page.addStyleTag({
            content: `
                *, *::before, *::after {
                    animation-duration: 0.001ms !important;
                    animation-delay: 0s !important;
                    transition-duration: 0.001ms !important;
                    transition-delay: 0s !important;
                }
            `
        }).catch(() => {});

        await page.waitForLoadState(waitFor || 'load', { timeout: 45_000 }).catch(err => {
            store.addLog(job.id, `waitFor ${waitFor || 'load'} skipped: ${err.message}`);
        });

        // FIX: networkidle pertama dipangkas 30s → 8s
        // Banyak site modern (analytics, ads, long-poll) tidak pernah reach networkidle
        // jadi 30s cuma buang waktu, 8s sudah cukup untuk aset utama
        await page.waitForLoadState('networkidle', { timeout: 8_000 }).catch(err => {
            store.addLog(job.id, `networkidle skipped: ${err.message}`);
        });

        await waitForFonts(page, job.id);

        // FIX: SS_APP_READY_TIMEOUT default dipangkas 20000 → 10000
        await waitForMeaningfulPaint(page, job.id, Number(process.env.SS_APP_READY_TIMEOUT || 10000));

        // #23a: wait adaptif berbasis event untuk SPA Next.js — fungsi ini
        // sudah ada tapi tidak pernah dipanggil. Return langsung bila bukan
        // Next.js, jadi tidak menambah waktu untuk situs biasa.
        await waitForSpaHydration(page, job.id);
        throwIfCancelled(job);

        if (waitForSelector) {
            store.addLog(job.id, `Waiting selector: ${waitForSelector}`);
            await page.waitForSelector(waitForSelector, { timeout: 30_000 });
        }

        // Scroll to trigger lazy-load, then wait for images
        if (scroll) {
            await autoScrollForLazyLoad(page, job.id);
            // FIX: networkidle setelah scroll dipangkas 10s → 3s, udah kelar scroll ga perlu lama
            await page.waitForLoadState('networkidle', { timeout: 3_000 }).catch(() => {});
        }

        // Final render delay (#5: sudah di-clamp maks 15 dtk di atas)
        if (renderDelayMs > 0) {
            store.addLog(job.id, `Final render delay ${renderDelayMs}ms...`);
            await page.waitForTimeout(renderDelayMs);
        }
        throwIfCancelled(job);

        // Scroll back to top, repaint
        await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
        await page.waitForTimeout(800); // FIX: dipangkas 1500 → 800ms

        // 'disabled' freezes animations at their final keyframe, preventing blank/mid-animation captures
        await page.screenshot({ path: outputPath, fullPage: Boolean(fullPage), animations: 'disabled' });
        await assertValidImageFile(outputPath, 'playwright screenshot');
    } catch (err) {
        const cur = store.get(job.id);
        if (cur && (cur.status === 'cancelled' || cur.status === 'failed')) throw err;
        store.addLog(job.id, `Playwright failed: ${err.message}`);
        if (!shouldUseExternalBrowserFallback(err)) throw err;
        await externalScreenshot(job, outputPath, safeUrl, viewportWidth, viewportHeight, cacheBust);
        return { fileName, fileUrl: fileUrl(fileName), sizeMb: fileSizeMb(outputPath), engine: 'external', cacheBust, imageCacheTtlMs: ttlMs };
    } finally {
        store.unregisterBrowser(job.id);
        try { if (context) await context.close(); } catch {}
        // Browser pool milik bersama — hanya ditutup bila job ini yang
        // me-launch-nya sendiri (pool dimatikan / ctx lama).
        try { if (browserOwned && browser) await browser.close(); } catch {}
        purgeExpiredImageCache(ttlMs, true);
    }

    await assertValidImageFile(outputPath, 'screenshot');
    return { fileName, fileUrl: fileUrl(fileName), sizeMb: fileSizeMb(outputPath), engine: 'playwright', cacheBust, imageCacheTtlMs: ttlMs };
}


    return { assertValidImageFile, normalizeImageToPng, shouldUseExternalBrowserFallback, truthyEnv, addScreenshotCacheBust, externalScreenshot, waitForFonts, autoScrollForLazyLoad, screenshotImageCacheDir, screenshotImageCacheTtlMs, cacheKeyForUrl, imageCachePaths, purgeExpiredImageCache, scheduleImageCacheDelete, safeImageResponseHeaders, routeImageWithMinuteCache, waitForMeaningfulPaint, waitForSpaHydration, handleScreenshot };
};
