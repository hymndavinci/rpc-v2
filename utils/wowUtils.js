const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const { fetch } = require('undici');
const { PORT: CONFIG_PORT } = require('./config');

let _cheerio = null;
function getCheerio() {
  if (!_cheerio) _cheerio = require('cheerio');
  return _cheerio;
}

let _sharp = null;
function getSharp() {
  if (!_sharp) _sharp = require('sharp');
  return _sharp;
}

const MAX_REDIRECTS = 5;
const MAX_TEXT_BYTES = 5 * 1024 * 1024;
const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
const DEFAULT_MAX_DOWNLOAD_BYTES = 25 * 1024 * 1024;

let _urlGuard = null;
function getUrlGuard() {
  if (!_urlGuard) {
    try {
      _urlGuard = require('../worker/src/urlGuard');
    } catch (e) {
      throw new Error(`urlGuard tidak tersedia: ${e.message}`);
    }
  }
  return _urlGuard;
}

function formatByteLimit(bytes) {
  const n = Number(bytes || 0);
  if (n < 1048576) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${Math.round(n / 1048576)} MB`;
}

async function safeFetchWithRedirects(targetUrl, { method = 'GET', headers = {}, signal, label = 'url' } = {}) {
  const { assertPublicHttpUrl } = getUrlGuard();
  let currentUrl = targetUrl;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const safeUrl = await assertPublicHttpUrl(currentUrl, label);
    const res = await fetch(safeUrl, {
      method,
      redirect: 'manual',
      signal,
      headers,
    });
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      await res.body?.cancel?.().catch?.(() => {});
      if (hop === MAX_REDIRECTS) throw new Error('Too many redirects');
      try {
        currentUrl = new URL(res.headers.get('location'), safeUrl).toString();
      } catch (err) {
        throw new Error(`Invalid redirect location: ${err.message}`);
      }
      continue;
    }
    return { res, finalUrl: safeUrl };
  }
  throw new Error('Too many redirects');
}

async function readResponseTextCapped(res, maxBytes = MAX_TEXT_BYTES) {
  const declared = Number(res.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel?.().catch?.(() => {});
    throw new Error(`Response melebihi batas ${formatByteLimit(maxBytes)}`);
  }
  if (!res.body) return '';
  const chunks = [];
  let total = 0;
  for await (const chunk of res.body) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      await res.body?.cancel?.().catch?.(() => {});
      throw new Error(`Response melebihi batas ${formatByteLimit(maxBytes)}`);
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function trim(value, max = 80) {
  const s = String(value ?? '').replace(/\s+/g, ' ').trim();
  return s.length > max ? s.slice(0, max - 1) + '…' : s;
}

function isUrl(input) {
  try {
    const u = new URL(input);
    return ['http:', 'https:'].includes(u.protocol);
  } catch (_) {
    return false;
  }
}

function normalizeUrl(input) {
  if (!input) return null;
  let raw = String(input).trim();
  if (!/^https?:\/\//i.test(raw)) raw = 'https://' + raw;
  try {
    const u = new URL(raw);
    if (!['http:', 'https:'].includes(u.protocol)) return null;
    return u.toString();
  } catch (_) {
    return null;
  }
}

function fmtBytes(bytes) {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB'];
  let v = n;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(i === 0 ? 0 : 1)} ${units[i]}`;
}

function fmtMs(ms) {
  if (!Number.isFinite(Number(ms))) return '?';
  return `${Math.round(ms)}ms`;
}

async function fetchSiteMeta(targetUrl, timeoutMs = 15000) {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const { res, finalUrl } = await safeFetchWithRedirects(targetUrl, {
      method: 'GET',
      signal: controller.signal,
      label: 'url',
      headers: {
        'user-agent': 'Mozilla/5.0 bunnyjellycat/1.0 WebCard',
        'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
      }
    });
    const contentType = res.headers.get('content-type') || '';
    let text = '';
    if (contentType.includes('text/html') || contentType.includes('application/xhtml')) {
      text = await readResponseTextCapped(res, MAX_TEXT_BYTES);
    } else {
      text = await readResponseTextCapped(res, MAX_TEXT_BYTES).catch(() => '');
    }
    const $ = getCheerio().load(text || '');
    const title = trim($('meta[property="og:title"]').attr('content') || $('title').first().text() || finalUrl, 90);
    const description = trim($('meta[property="og:description"]').attr('content') || $('meta[name="description"]').attr('content') || '', 170);
    const image = $('meta[property="og:image"]').attr('content') || $('meta[name="twitter:image"]').attr('content') || '';
    const iconHref = $('link[rel="icon"]').attr('href') || $('link[rel="shortcut icon"]').attr('href') || '/favicon.ico';
    const base = new URL(finalUrl);
    const favicon = iconHref ? new URL(iconHref, base).toString() : `${base.origin}/favicon.ico`;
    const headers = {};
    for (const [k, v] of res.headers.entries()) headers[k.toLowerCase()] = v;
    return {
      ok: res.ok,
      status: res.status,
      url: targetUrl,
      finalUrl,
      origin: base.origin,
      host: base.host,
      title,
      description,
      image: image ? new URL(image, base).toString() : '',
      favicon,
      contentType,
      responseTime: Date.now() - started,
      headers,
      htmlSize: Buffer.byteLength(text || '')
    };
  } finally {
    clearTimeout(timer);
  }
}

async function checkUrl(url, timeoutMs = 8000) {
  const started = Date.now();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const { res, finalUrl } = await safeFetchWithRedirects(url, {
      method: 'GET',
      signal: controller.signal,
      label: 'url',
      headers: { 'user-agent': 'bunnyjellycat/1.0' }
    });
    await res.body?.cancel?.().catch?.(() => {});
    return { ok: res.ok, status: res.status, time: Date.now() - started, url: finalUrl || url };
  } catch (e) {
    return { ok: false, error: e.name === 'AbortError' ? 'timeout' : e.message, time: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

function isLoopbackHost(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  return h === '127.0.0.1' || h === 'localhost' || h === '::1';
}

function getLocalWorkerBase() {
  const localBase = (process.env.LOCAL_WORKER_URL || `http://127.0.0.1:${process.env.WORKER_PORT || CONFIG_PORT}/worker-api`).replace(/\/$/, '');
  return new URL(localBase);
}

function isLocalWorkerOrigin(u, local) {
  if (isLoopbackHost(u.hostname)) return true;
  const allowedOrigins = new Set([local.origin]);
  for (const base of [process.env.PUBLIC_URL, process.env.WORKER_PUBLIC_URL, process.env.LOCAL_WORKER_URL]) {
    if (!base) continue;
    try { allowedOrigins.add(new URL(base).origin); } catch {}
  }
  if (allowedOrigins.has(u.origin)) return true;
  if (!process.env.PUBLIC_URL && !process.env.WORKER_PUBLIC_URL) {
    const expectedPort = local.port || String(process.env.WORKER_PORT || CONFIG_PORT);
    if (u.pathname.startsWith('/worker-api/files/') && String(u.port || '') === String(expectedPort)) {
      return true;
    }
  }
  return false;
}

function isLocalWorkerFileUrl(fileUrl) {
  if (String(process.env.WORKER_MODE || '').toLowerCase() === 'remote') return false;
  try {
    const u = new URL(fileUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    if (!u.pathname.startsWith('/worker-api/files/') && !u.pathname.startsWith('/files/')) return false;
    const base = getLocalWorkerBase();
    return isLocalWorkerOrigin(u, base);
  } catch (_) {
    return false;
  }
}

function toLocalWorkerFileUrl(fileUrl) {
  if (String(process.env.WORKER_MODE || '').toLowerCase() === 'remote') return fileUrl;
  try {
    const u = new URL(fileUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return fileUrl;
    if (u.pathname.startsWith('/worker-api/files/') || u.pathname.startsWith('/files/')) {
      const base = getLocalWorkerBase();
      if (!isLocalWorkerOrigin(u, base)) return fileUrl;
      const filePath = u.pathname.startsWith('/worker-api/') ? u.pathname.replace(/^\/worker-api/, '') : u.pathname;
      return `${base.origin}${base.pathname.replace(/\/$/, '')}${filePath}${u.search}`;
    }
  } catch (_) {}
  return fileUrl;
}

async function downloadBuffer(fileUrl, redirects = 0, timeoutMs = 120000, opts = {}) {
  if (redirects > MAX_REDIRECTS) throw new Error('Too many redirects');
  const isLocalWorker = !opts.guardPublic && isLocalWorkerFileUrl(fileUrl);
  const maxBytes = Number(opts.maxBytes || (isLocalWorker ? DEFAULT_MAX_DOWNLOAD_BYTES : MAX_IMAGE_BYTES));

  let realUrl = isLocalWorker ? toLocalWorkerFileUrl(fileUrl) : fileUrl;
  if (!isLocalWorker) {
    const { assertPublicHttpUrl } = getUrlGuard();
    realUrl = await assertPublicHttpUrl(realUrl, opts.label || 'url');
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const finishResolve = (val) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };
    const finishReject = (err) => {
      if (settled) return;
      settled = true;
      reject(err);
    };

    let parsed;
    try { parsed = new URL(realUrl); } catch (_) { return finishReject(new Error('Invalid URL')); }
    const lib = parsed.protocol === 'https:' ? https : http;
    const req = lib.get(realUrl, { headers: { 'user-agent': 'bunnyjellycat/1.0' }, timeout: timeoutMs }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        let next;
        try {
          next = new URL(res.headers.location, realUrl).toString();
        } catch (err) {
          res.resume();
          return finishReject(new Error(`Invalid redirect location: ${err.message}`));
        }
        res.resume();
        return downloadBuffer(next, redirects + 1, timeoutMs, opts).then(finishResolve, finishReject);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return finishReject(new Error(`HTTP ${res.statusCode}`));
      }
      const declared = Number(res.headers['content-length']);
      if (Number.isFinite(declared) && declared > maxBytes) {
        res.resume();
        return finishReject(new Error(`Download melebihi batas ${formatByteLimit(maxBytes)}`));
      }
      const chunks = [];
      let total = 0;
      res.on('data', (c) => {
        if (settled) return;
        total += c.length;
        if (total > maxBytes) {
          finishReject(new Error(`Download melebihi batas ${formatByteLimit(maxBytes)}`));
          res.destroy();
          req.destroy();
          return;
        }
        chunks.push(c);
      });
      res.on('end', () => finishResolve(Buffer.concat(chunks)));
      res.on('error', (err) => finishReject(err));
    });
    req.setTimeout(timeoutMs, () => {
      finishReject(new Error('Download timeout'));
      req.destroy();
    });
    req.on('error', (err) => finishReject(err));
  });
}

async function screenshotViaWorker(url, opts = {}) {
  let worker;
  try { worker = require('./workerClient'); } catch (_) { worker = require('../utils/workerClient'); }
  if (!worker || !worker.isConfigured()) throw new Error('Worker belum dikonfigurasi');
  const submit = await worker.submitScreenshot(url, {
    fullPage: opts.fullPage ?? false,
    width: opts.width || 1366,
    height: opts.height || 768,
    delay: opts.delay || Number(process.env.SS_RENDER_DELAY || 5000),
    wait: opts.wait,
    scroll: opts.scroll ?? true,
  });
  if (!submit.success) throw new Error(submit.error || 'Gagal submit screenshot');
  const jobId = submit.jobId;
  try {
    const job = await worker.pollJob(jobId, { intervalMs: 1500, timeoutMs: opts.timeoutMs || 180000 });
    const fileUrl = job?.result?.fileUrl;
    if (!fileUrl) throw new Error('Worker tidak mengembalikan file screenshot');
    const buffer = await downloadBuffer(fileUrl, 0, 120000, { maxBytes: DEFAULT_MAX_DOWNLOAD_BYTES });
    return { buffer, fileUrl, jobId, result: job.result || {} };
  } finally {
    try { await worker.deleteJob(jobId); } catch (_) {}
  }
}

async function bufferToDataUri(buffer, mime = 'image/png') {
  if (!buffer) return '';
  return `data:${mime};base64,${Buffer.from(buffer).toString('base64')}`;
}

async function remoteImageToDataUri(url) {
  if (!url) return '';
  try {
    const buf = await downloadBuffer(url, 0, 30000, { maxBytes: MAX_IMAGE_BYTES, guardPublic: true, label: 'image' });
    const meta = await getSharp()(buf).metadata().catch(() => ({}));
    const mime = meta.format === 'jpeg' || meta.format === 'jpg' ? 'image/jpeg' : meta.format === 'webp' ? 'image/webp' : meta.format === 'gif' ? 'image/gif' : 'image/png';
    return bufferToDataUri(buf, mime);
  } catch (_) {
    return '';
  }
}

function parseDiscordId(input) {
  const raw = String(input || '').trim();
  const mention = raw.match(/^<@!?(\d{15,25})>$/);
  if (mention) return mention[1];
  const id = raw.match(/^(\d{15,25})$/);
  return id ? id[1] : null;
}

async function resolveDiscordUser(client, message, query) {
  const raw = String(query || '').trim();
  if (!raw && message?.mentions?.users?.first) {
    const u = message.mentions.users.first();
    if (u) return { user: await client.users.fetch(u.id, { force: true }).catch(() => u), member: message.guild ? await message.guild.members.fetch(u.id).catch(() => null) : null, source: 'mention' };
  }

  const id = parseDiscordId(raw);
  if (id) {
    const user = await client.users.fetch(id, { force: true }).catch(() => null);
    if (!user) return null;
    const member = message.guild ? await message.guild.members.fetch(id).catch(() => null) : null;
    return { user, member, source: 'id' };
  }

  const q = raw.toLowerCase();
  const candidates = [];

  if (message.guild) {
    const members = await message.guild.members.fetch().catch(() => null);
    if (members) {
      for (const member of members.values()) {
        const user = member.user;
        const fields = [user.username, user.tag, user.globalName, member.displayName, user.id].filter(Boolean).map(x => String(x).toLowerCase());
        if (fields.some(x => x === q || x.includes(q))) candidates.push({ user, member, score: fields.includes(q) ? 2 : 1, source: message.guild.name });
      }
    }
  }

  for (const user of client.users.cache.values()) {
    const fields = [user.username, user.tag, user.globalName, user.id].filter(Boolean).map(x => String(x).toLowerCase());
    if (fields.some(x => x === q || x.includes(q)) && !candidates.some(c => c.user.id === user.id)) {
      candidates.push({ user, member: null, score: fields.includes(q) ? 2 : 1, source: 'client-cache' });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  if (!candidates.length) return null;
  const best = candidates[0];
  const full = await client.users.fetch(best.user.id, { force: true }).catch(() => best.user);
  return { user: full, member: best.member, source: best.source, candidates };
}

function discordCreatedAt(id) {
  try {
    const timestamp = Number((BigInt(id) >> 22n) + 1420070400000n);
    return new Date(timestamp);
  } catch (_) {
    return null;
  }
}

function cleanDirectoryContents(dir) {
  const root = process.cwd();
  const full = path.join(root, dir);
  let count = 0;
  let bytes = 0;
  if (!fs.existsSync(full)) return { dir, count, bytes, skipped: true };
  for (const item of fs.readdirSync(full)) {
    const target = path.join(full, item);
    try {
      const stat = fs.statSync(target);
      bytes += stat.isDirectory() ? 0 : stat.size;
      fs.rmSync(target, { recursive: true, force: true });
      count++;
    } catch (_) {}
  }
  return { dir, count, bytes, skipped: false };
}

async function svgToPng(svg) {
  return getSharp()(Buffer.from(svg)).png().toBuffer();
}

module.exports = {
  esc, trim, isUrl, normalizeUrl, fmtBytes, fmtMs,
  fetchSiteMeta, checkUrl, downloadBuffer, screenshotViaWorker,
  bufferToDataUri, remoteImageToDataUri, resolveDiscordUser,
  discordCreatedAt, cleanDirectoryContents, svgToPng,
};
