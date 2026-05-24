const fs = require('fs');
const path = require('path');
const http = require('http');
const https = require('https');
const cheerio = require('cheerio');
const sharp = require('sharp');
const { fetch } = require('undici');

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
    const res = await fetch(targetUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: {
        'user-agent': 'Mozilla/5.0 HymnPlus/1.0 WebCard',
        'accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8'
      }
    });
    const contentType = res.headers.get('content-type') || '';
    const finalUrl = res.url || targetUrl;
    let text = '';
    if (contentType.includes('text/html') || contentType.includes('application/xhtml')) {
      text = await res.text();
    } else {
      text = await res.text().catch(() => '');
    }
    const $ = cheerio.load(text || '');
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
    const res = await fetch(url, {
      method: 'GET',
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'user-agent': 'HymnPlus/1.0' }
    });
    await res.body?.cancel?.().catch?.(() => {});
    return { ok: res.ok, status: res.status, time: Date.now() - started, url: res.url || url };
  } catch (e) {
    return { ok: false, error: e.name === 'AbortError' ? 'timeout' : e.message, time: Date.now() - started };
  } finally {
    clearTimeout(timer);
  }
}

function toLocalWorkerFileUrl(fileUrl) {
  try {
    const u = new URL(fileUrl);
    if (u.pathname.startsWith('/worker-api/files/') || u.pathname.startsWith('/files/')) {
      const localBase = (process.env.LOCAL_WORKER_URL || `http://127.0.0.1:${process.env.PORT || 2105}/worker-api`).replace(/\/$/, '');
      const base = new URL(localBase);
      const filePath = u.pathname.startsWith('/worker-api/') ? u.pathname.replace(/^\/worker-api/, '') : u.pathname;
      return `${base.origin}${base.pathname.replace(/\/$/, '')}${filePath}${u.search}`;
    }
  } catch (_) {}
  return fileUrl;
}

function downloadBuffer(fileUrl, redirects = 0, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    if (redirects > 5) return reject(new Error('Too many redirects'));
    const realUrl = toLocalWorkerFileUrl(fileUrl);
    let parsed;
    try { parsed = new URL(realUrl); } catch (_) { return reject(new Error('Invalid URL')); }
    const lib = parsed.protocol === 'https:' ? https : http;
    const req = lib.get(realUrl, { headers: { 'user-agent': 'HymnPlus/1.0' }, timeout: timeoutMs }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        const next = new URL(res.headers.location, realUrl).toString();
        res.resume();
        return downloadBuffer(next, redirects + 1, timeoutMs).then(resolve).catch(reject);
      }
      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`HTTP ${res.statusCode}`));
      }
      const chunks = [];
      res.on('data', c => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    });
    req.setTimeout(timeoutMs, () => req.destroy(new Error('Download timeout')));
    req.on('error', reject);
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
    const buffer = await downloadBuffer(fileUrl);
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
    const buf = await downloadBuffer(url, 0, 30000);
    const meta = await sharp(buf).metadata().catch(() => ({}));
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
    const user = await client.users.fetch(id, { force: true });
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
  return sharp(Buffer.from(svg)).png().toBuffer();
}

module.exports = {
  esc, trim, isUrl, normalizeUrl, fmtBytes, fmtMs,
  fetchSiteMeta, checkUrl, downloadBuffer, screenshotViaWorker,
  bufferToDataUri, remoteImageToDataUri, resolveDiscordUser,
  discordCreatedAt, cleanDirectoryContents, svgToPng,
};
