'use strict';

/**
 * captchaSolver.js — OCR auto-solve untuk CAPTCHA Virtual Fisher.
 *
 * Basis: implementasi Python `autofishbot` (app/captcha.py) yang memakai
 * OCR.SPACE, diporting ke Node + beberapa perbaikan penting:
 *
 *   - OCR.SPACE hanya punya engine 1, 2, 3. Engine 5 (dipakai base lama)
 *     selalu dijawab HTTP 400 "E204: Invalid OCREngine value", yang membuat
 *     flag `solving` menggantung dan bot berhenti selamanya. Di sini daftar
 *     engine tervalidasi.
 *   - Setiap respons diperiksa (HTTP status, key `error`, `OCRExitCode`,
 *     `ParsedResults` kosong) sehingga tidak ada KeyError/TypeError yang
 *     membunuh thread solver.
 *   - Hasil dari beberapa varian gambar + beberapa engine divoting, bukan
 *     sekadar `pop()` hasil acak.
 *   - Gambar diunduh & di-preprocess lokal (sharp, opsional) menjadi beberapa
 *     varian (grayscale, threshold, invert) karena captcha Virtual Fisher
 *     punya background/noise dan kontras rendah.
 *   - Kuota gratis OCR.SPACE membatasi request paralel per engine (E552),
 *     jadi request dikirim berurutan dengan jeda kecil, bukan serentak.
 */

const OCR_ENDPOINT = 'https://api.ocr.space/parse/image';

// OCR.SPACE: engine valid hanya 1, 2, 3. Engine 2 paling cocok untuk captcha
// satu baris; 1 & 3 dipakai sebagai cadangan.
const OCR_ENGINES = [2, 1, 3];

const DEFAULT_TIMEOUT_MS = 15_000;
const REQUEST_GAP_MS = 900;
const MAX_CODES = 4;
const MIN_CODE_LEN = 4;
const MAX_CODE_LEN = 6;

// Karakter yang sering tertukar oleh OCR pada font captcha.
const AMBIGUOUS_GROUPS = [
    ['0', 'O', 'Q', 'D'],
    ['1', 'I', 'l', 'L', '|'],
    ['2', 'Z'],
    ['5', 'S'],
    ['8', 'B'],
    ['6', 'G', 'b'],
    ['9', 'g', 'q'],
];

function sleep(ms) {
    return new Promise((resolve) => {
        const timer = setTimeout(resolve, Math.max(0, ms));
        if (typeof timer.unref === 'function') timer.unref();
    });
}

function normalizeCaptchaCode(raw) {
    if (typeof raw !== 'string') return null;
    // Buang semua non-alfanumerik (spasi, tanda baca, newline) lalu cek panjang.
    const cleaned = raw.replace(/[^a-zA-Z0-9]/g, '');
    if (cleaned.length < MIN_CODE_LEN || cleaned.length > MAX_CODE_LEN) return null;
    return cleaned;
}

// Kata yang muncul di sekitar /verify tapi bukan kode captcha.
const NON_CODE_VERIFY_ARGS = new Set(['regen', 'result', 'answer', 'code', 'captcha', 'verify']);

/**
 * Ambil kode captcha langsung dari teks pesan Virtual Fisher.
 *
 * Sejak 2026 captcha Virtual Fisher dikirim sebagai Components V2 TEXT_DISPLAY
 * tanpa gambar, contoh:
 *
 *   ### Anti-bot
 *   /verify &lt;result&gt;
 *   Code: **sQ6L**
 *   Please use /verify `sQ6L` to continue playing.
 *
 * Kode bersifat case-sensitive, jadi nilai asli dipertahankan.
 *
 * @param {string} text
 * @returns {string|null}
 */
function extractCaptchaCodeFromText(text) {
    if (typeof text !== 'string' || !text) return null;
    const source = text.replace(/[*_`~]/g, '');

    const isCode = (value) => {
        const code = normalizeCaptchaCode(value);
        if (!code) return null;
        if (code.length < MIN_CODE_LEN) return null;
        if (NON_CODE_VERIFY_ARGS.has(code.toLowerCase())) return null;
        return code;
    };

    // 1. "Code: sQ6L" (paling eksplisit, format Virtual Fisher saat ini)
    const labeled = /(?:^|\n)\s*code\s*[:-]\s*([A-Za-z0-9]{4,8})\b/i.exec(source);
    if (labeled) {
        const code = isCode(labeled[1]);
        if (code) return code;
    }

    // 2. Kode di dalam backtick setelah /verify: "/verify `sQ6L`"
    const verifyArg = /\/verify\s+`{1,2}([A-Za-z0-9]{4,8})`{1,2}/i.exec(text);
    if (verifyArg) {
        const code = isCode(verifyArg[1]);
        if (code) return code;
    }

    return null;
}

/**
 * Buang kode duplikat (case-insensitive) dan urutkan berdasarkan jumlah vote.
 * @param {{code: string, weight?: number}[]} candidates
 * @returns {string[]}
 */
function voteCaptchaCodes(candidates) {
    const tally = new Map(); // UPPER -> { code: string, votes: number, firstIndex: number }
    let index = 0;
    for (const entry of Array.isArray(candidates) ? candidates : []) {
        const code = normalizeCaptchaCode(entry && entry.code);
        if (!code) {
            index += 1;
            continue;
        }
        const key = code.toUpperCase();
        const weight = Number.isFinite(entry.weight) && entry.weight > 0 ? entry.weight : 1;
        const current = tally.get(key);
        if (current) {
            current.votes += weight;
        } else {
            tally.set(key, { code, votes: weight, firstIndex: index });
        }
        index += 1;
    }

    return Array.from(tally.values())
        .sort((a, b) => (b.votes - a.votes) || (a.firstIndex - b.firstIndex))
        .map((item) => item.code);
}

/**
 * Tambahkan variasi kode dengan mengganti kelompok karakter ambigu
 * (0/O, 1/I/l, 5/S, ...). Berguna karena captcha Virtual Fisher
 * case-insensitive: salah baca 0<->O masih bisa lolos bila ditebak.
 * @param {string} code
 * @returns {string[]} variasi (tanpa kode asli)
 */
function expandAmbiguousCode(code) {
    const normalized = normalizeCaptchaCode(code);
    if (!normalized) return [];

    const variants = new Set();
    for (const group of AMBIGUOUS_GROUPS) {
        for (let i = 0; i < normalized.length; i += 1) {
            const ch = normalized[i];
            if (!group.includes(ch)) continue;
            for (const replacement of group) {
                if (replacement === ch) continue;
                variants.add(normalized.slice(0, i) + replacement + normalized.slice(i + 1));
            }
        }
    }
    return Array.from(variants).slice(0, MAX_CODES * 2);
}

function getSharp() {
    try {
        // sharp opsional: tanpa sharp solver tetap jalan memakai gambar asli
        // (atau URL langsung) dengan akurasi lebih rendah.
        // eslint-disable-next-line global-require
        return require('sharp');
    } catch {
        return null;
    }
}

/**
 * Bangun varian gambar untuk OCR: asli, grayscale, threshold hitam-putih,
 * dan kebalikannya. Semua kegagalan preprocessing diabaikan (pakai yang ada).
 */
async function buildImageVariants(buffer, mime) {
    const variants = [{ name: 'raw', buffer, mime: mime || 'image/png' }];
    if (!buffer || buffer.length === 0) return variants;

    const sharp = getSharp();
    if (!sharp) return variants;

    try {
        const meta = await sharp(buffer, { failOn: 'none' }).metadata();
        const width = Number(meta && meta.width) || 0;
        const height = Number(meta && meta.height) || 0;
        const longest = Math.max(width, height, 1);
        const target = 480;
        const scale = Math.min(6, Math.max(2, Math.ceil(target / longest)));
        const resizedWidth = Math.max(1, Math.round(width * scale));
        const resizedHeight = Math.max(1, Math.round(height * scale));

        const base = () =>
            sharp(buffer, { failOn: 'none' }).resize({
                width: resizedWidth,
                height: resizedHeight,
                fit: 'fill',
                kernel: 'lanczos3',
            });

        const gray = await base().greyscale().normalize().toFormat('png').toBuffer();
        variants.push({ name: 'gray', buffer: gray, mime: 'image/png' });

        const bw = await sharp(gray)
            .blur(0.5)
            .threshold(150)
            .toFormat('png')
            .toBuffer();
        variants.push({ name: 'bw', buffer: bw, mime: 'image/png' });

        const inverted = await sharp(bw).negate().toFormat('png').toBuffer();
        variants.push({ name: 'inverted', buffer: inverted, mime: 'image/png' });
    } catch {
        // Preprocessing gagal (format aneh / sharp tidak lengkap) -> pakai raw.
    }

    return variants;
}

function fetchImplDefault() {
    if (typeof globalThis.fetch === 'function') return globalThis.fetch.bind(globalThis);
    return null;
}

async function fetchWithTimeout(fetchImpl, url, options, timeoutMs) {
    const controller = typeof AbortController === 'function' ? new AbortController() : null;
    let timer = null;
    if (controller) {
        timer = setTimeout(() => controller.abort(), timeoutMs);
        if (typeof timer.unref === 'function') timer.unref();
    }
    try {
        return await fetchImpl(url, { ...options, signal: controller ? controller.signal : undefined });
    } finally {
        if (timer) clearTimeout(timer);
    }
}

function parseOcrPayload(payload) {
    if (!payload || typeof payload !== 'object') {
        return { ok: false, reason: 'invalid-json', texts: [] };
    }
    if (payload.error) {
        const reason = typeof payload.error === 'string'
            ? payload.error
            : (payload.error.message || JSON.stringify(payload.error)).slice(0, 200);
        return { ok: false, reason, texts: [] };
    }

    const results = Array.isArray(payload.ParsedResults) ? payload.ParsedResults : [];
    const texts = [];
    for (const result of results) {
        if (!result || typeof result !== 'object') continue;
        if (typeof result.ParsedText === 'string' && result.ParsedText.trim()) {
            texts.push(result.ParsedText);
        }
        if (typeof result.ErrorMessage === 'string' && result.ErrorMessage.trim()) {
            // ErrorMessage sering berisi info berguna saat FileParseExitCode != 1
        }
    }

    const ok = payload.OCRExitCode === 1 || texts.length > 0;
    return { ok, reason: ok ? '' : `OCRExitCode ${payload.OCRExitCode}`, texts };
}

function isRateLimited(reason) {
    return typeof reason === 'string' && (reason.includes('E552') || reason.includes('E500') || /rate limit/i.test(reason));
}

async function postOcrUpload({ buffer, mime, apiKey, engine, fetchImpl, timeoutMs }) {
    const form = new FormData();
    form.append('apikey', apiKey);
    form.append('language', 'eng');
    form.append('isOverlayRequired', 'false');
    form.append('scale', 'true');
    form.append('OCREngine', String(engine));
    form.append('filetype', mime === 'image/jpeg' ? 'JPG' : 'PNG');
    form.append('file', new Blob([buffer], { type: mime || 'image/png' }), 'captcha.png');

    const response = await fetchWithTimeout(fetchImpl, OCR_ENDPOINT, { method: 'POST', body: form }, timeoutMs);
    const raw = await response.text();
    let payload = null;
    try {
        payload = JSON.parse(raw);
    } catch {
        payload = null;
    }
    if (!payload) {
        return { ok: false, reason: `HTTP ${response.status}: non-JSON response`, texts: [] };
    }
    return parseOcrPayload(payload);
}

async function postOcrUrl({ imageUrl, apiKey, engine, fetchImpl, timeoutMs }) {
    const form = new FormData();
    form.append('apikey', apiKey);
    form.append('language', 'eng');
    form.append('isOverlayRequired', 'false');
    form.append('scale', 'true');
    form.append('OCREngine', String(engine));
    form.append('url', imageUrl);

    const response = await fetchWithTimeout(fetchImpl, OCR_ENDPOINT, { method: 'POST', body: form }, timeoutMs);
    const raw = await response.text();
    let payload = null;
    try {
        payload = JSON.parse(raw);
    } catch {
        payload = null;
    }
    if (!payload) {
        return { ok: false, reason: `HTTP ${response.status}: non-JSON response`, texts: [] };
    }
    return parseOcrPayload(payload);
}

async function downloadImage(imageUrl, fetchImpl, timeoutMs) {
    try {
        const response = await fetchWithTimeout(
            fetchImpl,
            imageUrl,
            {
                headers: {
                    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
                    Accept: 'image/*,*/*;q=0.8',
                },
            },
            timeoutMs,
        );
        if (!response.ok) return null;
        const contentType = (response.headers && typeof response.headers.get === 'function'
            ? response.headers.get('content-type')
            : '') || '';
        const arrayBuffer = await response.arrayBuffer();
        if (!arrayBuffer || arrayBuffer.byteLength === 0) return null;
        let mime = contentType.split(';')[0].trim().toLowerCase();
        if (!mime.startsWith('image/')) {
            if (imageUrl.toLowerCase().endsWith('.gif')) mime = 'image/gif';
            else if (imageUrl.toLowerCase().endsWith('.webp')) mime = 'image/webp';
            else mime = 'image/png';
        }
        return { buffer: Buffer.from(arrayBuffer), mime };
    } catch {
        return null;
    }
}

/**
 * Baca semua kode dari satu gambar captcha.
 *
 * @param {object} opts
 * @param {string} opts.imageUrl      URL gambar captcha (Discord CDN, dll)
 * @param {string} opts.apiKey        OCR.SPACE API key
 * @param {Function} [opts.fetchImpl] implementasi fetch (untuk test)
 * @param {number} [opts.timeoutMs]
 * @param {Function} [opts.log]       callback(pesan) untuk log manager
 * @returns {Promise<{codes: string[], source: string, error: string|null}>}
 */
async function solveCaptchaImage(opts = {}) {
    const imageUrl = typeof opts.imageUrl === 'string' ? opts.imageUrl : '';
    const apiKey = typeof opts.apiKey === 'string' ? opts.apiKey.trim() : '';
    const fetchImpl = typeof opts.fetchImpl === 'function' ? opts.fetchImpl : fetchImplDefault();
    const timeoutMs = Number.isFinite(opts.timeoutMs) && opts.timeoutMs > 0 ? opts.timeoutMs : DEFAULT_TIMEOUT_MS;
    const log = typeof opts.log === 'function' ? opts.log : () => {};

    if (!imageUrl) return { codes: [], source: 'none', error: 'no-image' };
    if (!apiKey) return { codes: [], source: 'none', error: 'no-api-key' };
    if (!fetchImpl) return { codes: [], source: 'none', error: 'no-fetch' };

    const candidates = [];
    const downloaded = await downloadImage(imageUrl, fetchImpl, timeoutMs);
    let source = 'url';

    let variants = [];
    if (downloaded && downloaded.buffer) {
        source = 'file';
        variants = await buildImageVariants(downloaded.buffer, downloaded.mime);
        log(`[*] CAPTCHA gambar diunduh (${downloaded.buffer.length} bytes, ${variants.length} varian OCR).`);
    } else {
        log('[*] Gagal mengunduh gambar CAPTCHA, OCR memakai URL langsung.');
        variants = [{ name: 'url', url: imageUrl }];
    }

    // Engine 2 diutamakan dan dicoba pada semua varian; engine 1/3 sebagai
    // cadangan hanya pada varian asli (hemat kuota API gratis).
    const plan = variants.map((variant) => ({ engine: 2, variant }));
    const fallbackVariant = variants[0];
    for (const engine of OCR_ENGINES) {
        if (engine === 2) continue;
        plan.push({ engine, variant: fallbackVariant });
    }

    let lastError = null;
    let lastRequestAt = 0;
    for (const step of plan) {
        const { engine, variant } = step;
        const gap = Date.now() - lastRequestAt;
        if (lastRequestAt && gap < REQUEST_GAP_MS) {
            await sleep(REQUEST_GAP_MS - gap);
        }
        lastRequestAt = Date.now();

        let result;
        const send = () =>
            variant.url
                ? postOcrUrl({ imageUrl: variant.url, apiKey, engine, fetchImpl, timeoutMs })
                : postOcrUpload({
                    buffer: variant.buffer,
                    mime: variant.mime,
                    apiKey,
                    engine,
                    fetchImpl,
                    timeoutMs,
                });

        try {
            result = await send();
        } catch (err) {
            lastError = err && err.message ? err.message : String(err);
            continue;
        }

        if (!result.ok) {
            lastError = result.reason || 'ocr-failed';
            if (isRateLimited(result.reason)) {
                // Kuota gratis: tunggu sebentar lalu coba sekali lagi.
                await sleep(1500);
                try {
                    result = await send();
                } catch (err) {
                    lastError = err && err.message ? err.message : String(err);
                    continue;
                }
                if (!result.ok) {
                    lastError = result.reason || lastError;
                    continue;
                }
            } else {
                continue;
            }
        }

        for (const text of result.texts) {
            const code = normalizeCaptchaCode(text);
            if (code) {
                candidates.push({ code, weight: engine === 2 ? 1.2 : 1 });
            }
        }

        // Konsensus kuat (kode sama terbaca >= 2x) -> berhenti, hemat kuota.
        if (engine === 2 && candidates.length >= 2) {
            const tally = new Map();
            for (const candidate of candidates) {
                const key = candidate.code.toUpperCase();
                tally.set(key, (tally.get(key) || 0) + 1);
            }
            if (Array.from(tally.values()).some((count) => count >= 2)) break;
        }
    }

    const codes = voteCaptchaCodes(candidates);
    if (codes.length === 0) {
        return { codes, source, error: lastError || 'no-valid-code' };
    }

    // Tambahkan variasi karakter ambigu di belakang kandidat utama.
    const expanded = [];
    for (const code of codes) {
        if (expanded.length >= MAX_CODES) break;
        expanded.push(code);
        for (const alt of expandAmbiguousCode(code)) {
            if (expanded.length >= MAX_CODES) break;
            if (!expanded.some((item) => item.toUpperCase() === alt.toUpperCase())) {
                expanded.push(alt);
            }
        }
    }

    return { codes: expanded.slice(0, MAX_CODES), source, error: null };
}

module.exports = {
    OCR_ENDPOINT,
    OCR_ENGINES,
    MIN_CODE_LEN,
    MAX_CODE_LEN,
    normalizeCaptchaCode,
    extractCaptchaCodeFromText,
    voteCaptchaCodes,
    expandAmbiguousCode,
    buildImageVariants,
    parseOcrPayload,
    solveCaptchaImage,
};
