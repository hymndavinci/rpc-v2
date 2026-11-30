const axios = require('axios');
const FormData = require('form-data');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { assertPublicHttpUrl } = require('../worker/src/urlGuard');

let MessageAttachment = null;
try { MessageAttachment = require('discord.js-selfbot-v13').MessageAttachment; } catch {}

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const TIMEOUT = Number(process.env.OURIN_TIMEOUT_MS || 60000);
const MAX_UPLOAD_MB = Number(process.env.OURIN_MAX_UPLOAD_MB || 24);
const FFMPEG_PATH = process.env.FFMPEG_PATH || (() => { try { return require('ffmpeg-static'); } catch { return 'ffmpeg'; } })();

// Batas byte download (item #12): konsisten dengan batas attachment Discord
// 25 MB. Sebelumnya getBuffer memakai maxContentLength: Infinity dan
// membuffer seluruh respons ke RAM SEBELUM dicek ukurannya — file 5 GB
// akan OOM duluan. Kini: cek content-length dulu, lalu abort saat streaming
// melewati batas.
const MAX_DOWNLOAD_BYTES = 25 * 1024 * 1024;
const MAX_JSON_BYTES = 10 * 1024 * 1024;
const MAX_REDIRECTS = 5;

// GET aman: validasi SSRF (urlGuard) pada URL awal + tiap hop redirect,
// redirect diikuti manual (axios maxRedirects: 0) agar tiap hop tervalidasi,
// byte cap saat streaming. Mengembalikan Buffer body (status 2xx saja).
async function fetchBufferSafe(url, { headers = {}, maxBytes = MAX_DOWNLOAD_BYTES, timeoutMs = TIMEOUT } = {}) {
  let current = await assertPublicHttpUrl(url, 'url');
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const res = await axios.get(current, {
      responseType: 'stream',
      timeout: timeoutMs,
      maxRedirects: 0,
      headers,
      validateStatus: () => true,
    });
    const status = res.status;
    const loc = res.headers && res.headers.location;
    if (status >= 300 && status < 400 && loc) {
      if (res.data && typeof res.data.destroy === 'function') res.data.destroy();
      if (hop >= MAX_REDIRECTS) throw new Error(`Terlalu banyak redirect (${MAX_REDIRECTS})`);
      current = await assertPublicHttpUrl(new URL(loc, current).toString(), 'redirect location');
      continue;
    }
    if (status < 200 || status >= 300) {
      if (res.data && typeof res.data.destroy === 'function') res.data.destroy();
      throw new Error(`HTTP ${status}`);
    }
    const declared = Number((res.headers && res.headers['content-length']) || 0);
    if (declared > maxBytes) {
      if (res.data && typeof res.data.destroy === 'function') res.data.destroy();
      throw new Error(`Response terlalu besar: content-length ${declared} > ${maxBytes} bytes`);
    }
    const chunks = [];
    let total = 0;
    try {
      for await (const chunk of res.data) {
        total += chunk.length;
        if (total > maxBytes) {
          res.data.destroy();
          throw new Error(`Response terlalu besar: > ${maxBytes} bytes`);
        }
        chunks.push(chunk);
      }
    } catch (err) {
      if (res.data && typeof res.data.destroy === 'function') res.data.destroy();
      throw err;
    }
    return Buffer.concat(chunks);
  }
  throw new Error('Redirect loop tidak valid');
}

async function getJson(url, headers = {}) {
  const buf = await fetchBufferSafe(url, {
    headers: { 'User-Agent': UA, ...headers },
    maxBytes: MAX_JSON_BYTES,
  });
  return JSON.parse(buf.toString('utf8'));
}

async function getBuffer(url, headers = {}) {
  return fetchBufferSafe(url, {
    headers: { 'User-Agent': UA, Referer: 'https://www.tiktok.com/', Accept: '*/*', ...headers },
    maxBytes: MAX_DOWNLOAD_BYTES,
  });
}

function pickExt(url, fallback = 'bin') {
  try {
    const p = new URL(url).pathname.split('/').pop() || '';
    const m = p.match(/\.([a-z0-9]{2,5})$/i);
    return m ? m[1].toLowerCase() : fallback;
  } catch { return fallback; }
}

function safeFileName(name = 'file.bin') {
  const clean = String(name || 'file.bin').replace(/[\\/:*?"<>|]+/g, '-').replace(/\s+/g, '-').slice(0, 120);
  return clean || 'file.bin';
}

function isMp4Name(name = '') {
  return /\.mp4$/i.test(String(name || ''));
}

function looksLikeMp4(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 16) return false;
  return buffer.slice(4, 12).toString('latin1').includes('ftyp');
}

function runFfmpeg(args, timeoutMs = 45000) {
  return new Promise((resolve, reject) => {
    const proc = spawn(FFMPEG_PATH || 'ffmpeg', args, { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      reject(new Error('ffmpeg timeout'));
    }, timeoutMs);
    proc.stderr.on('data', d => { err += d.toString(); if (err.length > 3000) err = err.slice(-3000); });
    proc.on('error', e => { clearTimeout(timer); reject(e); });
    proc.on('close', code => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error((err || `ffmpeg exit ${code}`).split('\n').slice(-3).join(' ')));
    });
  });
}

async function normalizeMp4(buffer) {
  if (!looksLikeMp4(buffer)) return buffer;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hplus-mp4-'));
  const input = path.join(dir, 'input.mp4');
  const output = path.join(dir, 'output.mp4');
  try {
    fs.writeFileSync(input, buffer);
    // Copy streams first. This moves moov atom for Discord inline preview without quality loss.
    await runFfmpeg(['-y', '-i', input, '-map', '0', '-c', 'copy', '-movflags', '+faststart', output]);
    const out = fs.readFileSync(output);
    return out.length ? out : buffer;
  } catch {
    try {
      await runFfmpeg(['-y', '-i', input, '-c:v', 'libx264', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', output], 90000);
      const out = fs.readFileSync(output);
      return out.length ? out : buffer;
    } catch {
      return buffer;
    }
  } finally {
    fs.rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }, () => {});
  }
}

function ffmpegInspect(file, timeoutMs = 30000) {
  return new Promise((resolve, reject) => {
    const proc = spawn(FFMPEG_PATH || 'ffmpeg', ['-hide_banner', '-i', file], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      reject(new Error('ffmpeg inspect timeout'));
    }, timeoutMs);
    proc.stderr.on('data', d => { err += d.toString(); if (err.length > 12000) err = err.slice(-12000); });
    proc.on('error', e => { clearTimeout(timer); reject(e); });
    proc.on('close', () => {
      clearTimeout(timer);
      resolve(err);
    });
  });
}

async function prepareDiscordVideoMp4(buffer) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hplus-video-'));
  const input = path.join(dir, 'input.bin');
  const output = path.join(dir, 'discord-video.mp4');
  try {
    fs.writeFileSync(input, buffer);
    const info = await ffmpegInspect(input).catch(() => '');
    if (!/Video:\s/i.test(info)) throw new Error('media tidak punya video stream');

    // Force real Discord-previewable MP4. Audio-only MP4 will fail because 0:v:0 is mandatory.
    await runFfmpeg([
      '-y',
      '-i', input,
      '-map', '0:v:0',
      '-map', '0:a?',
      '-c:v', 'libx264',
      '-preset', 'veryfast',
      '-pix_fmt', 'yuv420p',
      '-c:a', 'aac',
      '-b:a', '128k',
      '-movflags', '+faststart',
      output
    ], 120000);

    const out = fs.readFileSync(output);
    if (!out.length) throw new Error('ffmpeg output kosong');
    return out;
  } finally {
    fs.rm(dir, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }, () => {});
  }
}

async function sendRemoteVideoRaw(message, urls, name = 'video.mp4', content = '') {
  const candidates = [...new Set((Array.isArray(urls) ? urls : [urls]).filter(Boolean))];
  const errors = [];

  for (const url of candidates) {
    try {
      const buffer = await getBuffer(url, { Accept: 'video/mp4,video/*,*/*' });
      if (!looksLikeMp4(buffer)) throw new Error('response bukan MP4');
      if (buffer.length > MAX_UPLOAD_MB * 1024 * 1024) {
        return message.channel.send(`${content ? content + '\n' : ''}${url}`);
      }
      const attachment = makeAttachment(buffer, safeFileName(name).replace(/\.[a-z0-9]+$/i, '') + '.mp4', 'video/mp4');
      return message.channel.send({ content, files: [attachment] });
    } catch (err) {
      errors.push(err?.message || String(err));
    }
  }

  throw new Error(errors.slice(-3).join(' | ') || 'tidak ada kandidat video valid');
}

async function sendRemoteVideo(message, urls, name = 'video.mp4', content = '') {
  const candidates = [...new Set((Array.isArray(urls) ? urls : [urls]).filter(Boolean))];
  const errors = [];

  for (const url of candidates) {
    try {
      let buffer = await getBuffer(url, { Accept: 'video/mp4,video/*,*/*' });
      if (buffer.length > MAX_UPLOAD_MB * 1024 * 1024) {
        return message.channel.send(`${content ? content + '\n' : ''}${url}`);
      }
      buffer = await prepareDiscordVideoMp4(buffer);
      if (buffer.length > MAX_UPLOAD_MB * 1024 * 1024) {
        return message.channel.send(`${content ? content + '\n' : ''}${url}`);
      }
      const attachment = makeAttachment(buffer, safeFileName(name).replace(/\.[a-z0-9]+$/i, '') + '.mp4', 'video/mp4');
      return message.channel.send({ content, files: [attachment] });
    } catch (err) {
      errors.push(err?.message || String(err));
    }
  }

  throw new Error(errors.slice(-3).join(' | ') || 'tidak ada kandidat video valid');
}

function makeAttachment(buffer, name, contentType) {
  const fileName = safeFileName(name);
  if (MessageAttachment) {
    const att = new MessageAttachment(buffer, fileName);
    if (contentType) att.contentType = contentType;
    return att;
  }
  return { attachment: buffer, name: fileName, contentType };
}

async function sendRemoteFile(message, url, name = 'file.bin', content = '') {
  const fileName = safeFileName(name);
  const isVideo = isMp4Name(fileName);

  try {
    // Cek ukuran dulu via HEAD (URL divalidasi SSRF; redirect TIDAK diikuti
    // di sini — bila 3xx, ukuran dianggap tak diketahui dan getBuffer yang
    // memvalidasi tiap hop redirectnya).
    const safeUrl = await assertPublicHttpUrl(url, 'url');
    const head = await axios.head(safeUrl, { timeout: 12000, maxRedirects: 0, headers: { 'User-Agent': UA, Referer: 'https://www.tiktok.com/' }, validateStatus: () => true });
    const size = Number(head.headers['content-length'] || 0);
    if (size && size > MAX_UPLOAD_MB * 1024 * 1024) {
      return message.channel.send(`${content ? content + '\n' : ''}${url}`);
    }
  } catch {}

  try {
    let buffer = await getBuffer(url);
    if (buffer.length > MAX_UPLOAD_MB * 1024 * 1024) return message.channel.send(`${content ? content + '\n' : ''}${url}`);

    if (isVideo) buffer = await normalizeMp4(buffer);
    const attachment = makeAttachment(buffer, fileName, isVideo ? 'video/mp4' : undefined);
    return message.channel.send({ content, files: [attachment] });
  } catch (e) {
    return message.channel.send(`${content ? content + '\n' : ''}${url}`);
  }
}

async function sendRemoteFilesBatch(message, items = [], content = '', batchSize = 10) {
  const cleanItems = (items || []).filter(Boolean);
  if (!cleanItems.length) throw new Error('tidak ada file untuk dikirim');
  const chunks = [];
  for (let i = 0; i < cleanItems.length; i += batchSize) chunks.push(cleanItems.slice(i, i + batchSize));

  let sent = 0;
  for (let c = 0; c < chunks.length; c++) {
    const files = [];
    const fallbacks = [];
    for (const item of chunks[c]) {
      const url = typeof item === 'string' ? item : item.url;
      const name = safeFileName((typeof item === 'string' ? '' : item.name) || `slide-${sent + files.length + 1}.${pickExt(url, 'jpg')}`);
      try {
        const buffer = await getBuffer(url, { Accept: 'image/avif,image/webp,image/apng,image/*,*/*' });
        if (buffer.length > MAX_UPLOAD_MB * 1024 * 1024) {
          fallbacks.push(url);
          continue;
        }
        files.push(makeAttachment(buffer, name));
      } catch {
        fallbacks.push(url);
      }
    }

    const text = c === 0 ? content : '';
    if (files.length) await message.channel.send({ content: text, files });
    else if (text || fallbacks.length) await message.channel.send([text, ...fallbacks].filter(Boolean).join('\n'));
    if (fallbacks.length && files.length) await message.channel.send(fallbacks.join('\n')).catch(() => {});
    sent += chunks[c].length;
  }
}

async function uploadToTmpFiles(buffer, filename = 'image.jpg', contentType = 'application/octet-stream') {
  const form = new FormData();
  form.append('file', buffer, { filename, contentType, knownLength: buffer.length });
  const res = await axios.post('https://tmpfiles.org/api/v1/upload', form, {
    headers: { ...form.getHeaders(), Accept: 'application/json' },
    timeout: TIMEOUT,
    maxBodyLength: Infinity,
    maxContentLength: 1024 * 1024, // respons hanya JSON kecil; dulu Infinity
    validateStatus: () => true,
  });
  if (res.status < 200 || res.status >= 300) throw new Error(`tmpfiles HTTP ${res.status}`);
  const raw = res.data?.data?.url;
  if (!raw) throw new Error('tmpfiles tidak balikin url');
  return String(raw).replace(/^https?:\/\/tmpfiles\.org\/(?!dl\/)/i, 'https://tmpfiles.org/dl/');
}

async function uploadToTelegraph(buffer, filename = 'image.jpg') {
  const form = new FormData();
  form.append('file', buffer, { filename });
  const res = await axios.post('https://telegra.ph/upload', form, {
    headers: { ...form.getHeaders(), 'User-Agent': UA }, timeout: TIMEOUT, validateStatus: () => true,
  });
  if (res.status < 200 || res.status >= 300) throw new Error(`telegraph HTTP ${res.status}`);
  if (res.data?.[0]?.src) return 'https://telegra.ph' + res.data[0].src;
  throw new Error('telegraph gagal upload');
}

async function uploadImage(buffer, filename = 'image.jpg') {
  try { return await uploadToTmpFiles(buffer, filename); } catch {}
  return uploadToTelegraph(buffer, filename);
}

async function getImageFromMessage(message) {
  const first = message.attachments?.first?.();
  if ((first && /^image\//.test(first.contentType || '')) || first?.url?.match(/\.(png|jpe?g|webp)(?:[?#]|$)/i)) {
    return await getBuffer(first.url);
  }
  if (message.reference?.messageId) {
    const ref = await message.channel.messages.fetch(message.reference.messageId).catch(() => null);
    const att = ref?.attachments?.first?.();
    if (att?.url) return await getBuffer(att.url);
  }
  throw new Error('reply/kirim gambar');
}

function argsFrom(argv) {
  return Array.isArray(argv) ? argv.join(' ').trim() : String(argv || '').trim();
}

module.exports = { getJson, getBuffer, sendRemoteFile, sendRemoteFilesBatch, sendRemoteVideo, sendRemoteVideoRaw, uploadImage, uploadToTmpFiles, getImageFromMessage, pickExt, argsFrom };
