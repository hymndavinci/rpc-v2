const axios = require('axios');
const FormData = require('form-data');
const crypto = require('crypto');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const TIMEOUT = Number(process.env.MIRROR_TIMEOUT_MS || 120000);
const MAX_SIZE_MB = Number(process.env.MIRROR_MAX_SIZE_MB || 512);
const MAX_SIZE = MAX_SIZE_MB * 1024 * 1024;
const MAX_REDIRECTS = 5;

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

function safeName(name = 'file.bin') {
  const clean = String(name).split(/[\\/]/).pop().replace(/[<>:"|?*\x00-\x1f]/g, '_').trim();
  return clean || `file-${Date.now()}.bin`;
}

function sizeHuman(bytes = 0) {
  const n = Number(bytes || 0);
  if (!n) return 'unknown';
  const units = ['B', 'KB', 'MB', 'GB'];
  let v = n; let i = 0;
  while (v >= 1024 && i < units.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${units[i]}`;
}

function filenameFromUrl(url) {
  try {
    const u = new URL(url);
    const last = decodeURIComponent((u.pathname.split('/').filter(Boolean).pop() || '')).trim();
    if (last && last.includes('.')) return safeName(last);
  } catch {}
  return `mirror-${Date.now()}.bin`;
}

async function downloadUrl(url, filename) {
  const { assertPublicHttpUrl } = getUrlGuard();
  let currentUrl = url;
  let res = null;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    currentUrl = await assertPublicHttpUrl(currentUrl, 'mirror url');
    res = await axios.get(currentUrl, {
      responseType: 'stream',
      timeout: TIMEOUT,
      maxRedirects: 0,
      headers: { 'User-Agent': UA, Referer: 'https://www.google.com/' },
      validateStatus: () => true,
    });

    if (res.status >= 300 && res.status < 400 && res.headers.location) {
      res.data?.destroy?.();
      if (hop === MAX_REDIRECTS) throw new Error('Too many redirects');
      currentUrl = new URL(res.headers.location, currentUrl).toString();
      continue;
    }
    break;
  }

  if (!res || res.status < 200 || res.status >= 300) {
    res?.data?.destroy?.();
    throw new Error(`download HTTP ${res ? res.status : 'unknown'}`);
  }

  const declared = Number(res.headers['content-length']);
  if (Number.isFinite(declared) && declared > MAX_SIZE) {
    res.data?.destroy?.();
    throw new Error(`file kegedean (${sizeHuman(declared)}), limit ${MAX_SIZE_MB} MB`);
  }

  const buffer = await new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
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

    res.data.on('data', (chunk) => {
      if (settled) return;
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      total += buf.length;
      if (total > MAX_SIZE) {
        finishReject(new Error(`file kegedean (${sizeHuman(total)}), limit ${MAX_SIZE_MB} MB`));
        res.data.destroy();
        return;
      }
      chunks.push(buf);
    });
    res.data.on('end', () => finishResolve(Buffer.concat(chunks)));
    res.data.on('error', (err) => finishReject(err));
  });

  return {
    buffer,
    filename: safeName(filename || filenameFromUrl(currentUrl)),
    contentType: res.headers['content-type'] || 'application/octet-stream',
    size: buffer.length,
  };
}

async function getInputFile(message, args = []) {
  const directUrl = Array.isArray(args) ? args.find((x) => /^https?:\/\//i.test(x)) : null;
  if (directUrl) return downloadUrl(directUrl);

  let att = message.attachments?.first?.();
  if (!att && message.reference?.messageId) {
    const ref = await message.channel.messages.fetch(message.reference.messageId).catch(() => null);
    att = ref?.attachments?.first?.();
  }
  if (!att?.url) throw new Error('pakai URL atau reply attachment');
  return downloadUrl(att.url, att.name || filenameFromUrl(att.url));
}

async function postMultipart(url, fields, fileField, file, extraHeaders = {}) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields || {})) form.append(k, v);
  form.append(fileField, file.buffer, { filename: file.filename, contentType: file.contentType, knownLength: file.buffer.length });
  const res = await axios.post(url, form, {
    headers: { ...form.getHeaders(), 'User-Agent': UA, Accept: 'application/json,text/plain,*/*', ...extraHeaders },
    timeout: TIMEOUT,
    maxBodyLength: Infinity,
    maxContentLength: Infinity,
    validateStatus: () => true,
  });
  if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`);
  return res.data;
}

async function uploadTmpFiles(file) {
  const data = await postMultipart('https://tmpfiles.org/api/v1/upload', {}, 'file', file);
  const raw = data?.data?.url;
  if (!raw) throw new Error('no url');
  return String(raw).replace(/^https?:\/\/tmpfiles\.org\/(?!dl\/)/i, 'https://tmpfiles.org/dl/');
}

async function uploadCatbox(file) {
  const data = await postMultipart('https://catbox.moe/user/api.php', { reqtype: 'fileupload' }, 'fileToUpload', file, { Accept: 'text/plain,*/*' });
  const url = String(data || '').trim();
  if (!/^https?:\/\//.test(url)) throw new Error(url || 'no url');
  return url;
}

async function uploadGofile(file) {
  // GoFile public endpoint. If it changes, command still continues with other providers.
  const data = await postMultipart('https://store1.gofile.io/uploadFile', {}, 'file', file);
  const url = data?.data?.downloadPage || data?.data?.directLink;
  if (!url) throw new Error('no url');
  return url;
}

async function uploadPixeldrain(file) {
  const form = new FormData();
  form.append('file', file.buffer, { filename: file.filename, contentType: file.contentType, knownLength: file.buffer.length });
  const res = await axios.post('https://pixeldrain.com/api/file', form, {
    headers: { ...form.getHeaders(), 'User-Agent': UA }, timeout: TIMEOUT,
    maxBodyLength: Infinity, maxContentLength: Infinity, validateStatus: () => true,
  });
  if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`);
  const id = res.data?.id;
  if (!id) throw new Error('no id');
  return `https://pixeldrain.com/u/${id}`;
}

async function uploadTelegraph(file) {
  if (!/^image\//i.test(file.contentType) && !/\.(png|jpe?g|gif|webp)$/i.test(file.filename)) throw new Error('image only');
  const data = await postMultipart('https://telegra.ph/upload', {}, 'file', file);
  if (Array.isArray(data) && data[0]?.src) return 'https://telegra.ph' + data[0].src;
  throw new Error('no url');
}

const PROVIDERS = {
  gofile: uploadGofile,
  pixeldrain: uploadPixeldrain,
  catbox: uploadCatbox,
  tmpfiles: uploadTmpFiles,
  telegraph: uploadTelegraph,
};

async function uploadMany(file, names = ['gofile', 'pixeldrain', 'catbox', 'tmpfiles']) {
  const results = await Promise.allSettled(names.map(async (name) => ({ name, url: await PROVIDERS[name](file) })));
  return results.map((r, i) => r.status === 'fulfilled'
    ? r.value
    : { name: names[i], error: r.reason?.message || 'failed' });
}

function providerLabel(name = '') {
  const map = { gofile: 'GoFile', pixeldrain: 'Pixeldrain', catbox: 'Catbox', tmpfiles: 'TmpFiles', telegraph: 'Telegraph' };
  return map[name] || name;
}

function formatMirrorResult(file, results, title = 'Mirror Result') {
  const ok = results.filter((x) => x.url);
  const fail = results.filter((x) => x.error);
  const lines = [
    `╭─ ✅ ${title}`,
    `│ File: ${file.filename}`,
    `│ Size: ${sizeHuman(file.size || file.buffer?.length)}`,
    `│ Success: ${ok.length}/${results.length}`,
    '│'
  ];
  if (ok.length) {
    for (const r of ok) {
      lines.push(`│ ${providerLabel(r.name)}:`);
      lines.push(`│ ${r.url}`);
      lines.push('│');
    }
  }
  if (fail.length) lines.push(`│ Failed: ${fail.map((x) => `${providerLabel(x.name)}(${x.error})`).join(', ')}`);
  lines.push('╰──────────────');
  return lines.join('\n').slice(0, 1900);
}

module.exports = {
  PROVIDERS,
  getInputFile,
  downloadUrl,
  uploadMany,
  formatMirrorResult,
  sizeHuman,
  safeName,
};
