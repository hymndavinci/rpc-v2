/**
 * utils/workerJobUtils.js
 * Helper untuk command-command worker di server 1.
 * Jangan isi file ini dengan workerClient langsung; workerClient tetap di utils/workerClient.js.
 *
 * Modul ini adalah SATU-SATUNYA sumber kebenaran untuk jalur download worker
 * (dulunya disalin mentah ke dl.js/mp3.js/mp4.js/meta.js/scrape.js/ss.js —
 * lihat #17). Command tipis hanya memanggil `runDownloadJob` / `submitAndPoll`.
 */

const http = require('http');
const https = require('https');
const path = require('path');
const worker = require('./workerClient');
const { PORT: CONFIG_PORT } = require('./config');

// Batas upload attachment Discord — download buffer tidak pernah melebihi ini.
const DEFAULT_MAX_DOWNLOAD_BYTES = 25 * 1024 * 1024;
// Thumbnail video dari metadata: kecil; cap lebih ketat.
const THUMBNAIL_MAX_BYTES = 5 * 1024 * 1024;

// ── Allowlist format media (#5, sisi command) ───────────────────────────────
// Format di luar daftar ini DITOLAK sebelum submit job — nilai format mentah
// dari user pernah bisa lolos ke yt-dlp/ffmpeg (path traversal + injeksi
// filter). Daftar ini mencakup semua format di usage string command + format
// umum yt-dlp yang aman. Validasi sisi worker tetap ada (defense in depth).
const AUDIO_FORMATS = ['mp3', 'opus', 'm4a', 'wav', 'flac', 'ogg', 'aac'];
const VIDEO_FORMATS = ['mp4', 'webm', 'mkv', 'mov', 'avi'];
const CONVERT_FORMATS = [
  '3gp', 'aac', 'aiff', 'avi', 'flac', 'gif', 'm4a', 'm4v', 'mkv', 'mov',
  'mp3', 'mp4', 'oga', 'ogg', 'ogv', 'opus', 'wav', 'webm', 'wma',
];

function codeBlock(text = '') {
  const safe = String(text).replace(/```/g, "''' ").slice(0, 1900);
  return `\`\`\`\n${safe}\n\`\`\``;
}

function isUrl(value) {
  try {
    const u = new URL(String(value));
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

function fmtSize(mb) {
  const n = Number(mb || 0);
  if (!n) return '?';
  return n >= 1 ? `${n.toFixed(1)} MB` : `${Math.max(1, Math.round(n * 1024))} KB`;
}

function fmtDuration(sec) {
  if (!sec) return '?';
  sec = Math.floor(sec);
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60), s = sec % 60;
  if (m < 60) return `${m}m ${s}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

function extFromUrl(fileUrl, fallback = 'bin') {
  try {
    const clean = new URL(fileUrl).pathname;
    const ext = path.extname(clean).replace('.', '').toLowerCase();
    return ext || fallback;
  } catch {
    return fallback;
  }
}

// ── Clamp + validasi argumen job (#5, sisi command) ─────────────────────────

function clampInt(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(n)));
}

/**
 * Clamp parameter numerik dari argumen user sebelum submit job.
 * Batas mengikuti plan #5: delay maks 15 dtk, viewport 320–1920 × 240–3000.
 * Field yang tidak ada dibiarkan tidak ada (tidak disuntik default).
 */
function clampJobOpts(opts = {}) {
  const out = { ...opts };
  if (out.maxHeight !== undefined) out.maxHeight = clampInt(out.maxHeight, 144, 2160, 1080);
  if (out.delay !== undefined) out.delay = clampInt(out.delay, 0, 15000, 5000);
  if (out.width !== undefined) out.width = clampInt(out.width, 320, 1920, 1366);
  if (out.height !== undefined) out.height = clampInt(out.height, 240, 3000, 768);
  if (out.crf !== undefined) out.crf = clampInt(out.crf, 0, 51, 23);
  if (out.fps !== undefined) out.fps = clampInt(out.fps, 1, 60, 30);
  if (out.duration !== undefined) out.duration = clampInt(out.duration, 1, 30, 5);
  if (out.imageCacheTtl !== undefined) out.imageCacheTtl = clampInt(out.imageCacheTtl, 0, 3600000, 60000);
  return out;
}

function validateMediaFormat(kind, format) {
  const fmt = String(format || '').toLowerCase().trim();
  const allowed = kind === 'audio'
    ? AUDIO_FORMATS
    : kind === 'convert'
      ? CONVERT_FORMATS
      : VIDEO_FORMATS;
  if (!allowed.includes(fmt)) {
    return { ok: false, error: `Format tidak didukung: ${format}. Pilihan ${kind}: ${allowed.join(', ')}` };
  }
  return { ok: true, format: fmt };
}

// ── URL guard (SSRF) ────────────────────────────────────────────────────────
// Lazy require supaya modul ini tetap bisa di-load walau worker tidak ada;
// jalur yang butuh guard FAIL-CLOSED bila urlGuard tidak bisa dimuat.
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

/**
 * Download URL ke Buffer dengan byte cap + (opsional) SSRF guard.
 *
 * @param {string} fileUrl
 * @param {number|object} [redirectsOrOpts] jumlah redirect (internal) ATAU
 *   objek opsi bila dipanggil sebagai downloadBuffer(url, opts)
 * @param {object} [maybeOpts] opsi bila argumen ke-2 adalah jumlah redirect
 * @param {number} [opts.maxBytes] default 25 MB (batas attachment Discord)
 * @param {boolean} [opts.guardPublic] bila true, jalankan assertPublicHttpUrl
 *   pada URL awal + tiap hop redirect (untuk URL eksternal yang dikontrol
 *   pihak lain, mis. thumbnail dari metadata video). JANGAN dipakai untuk
 *   file worker lokal (127.0.0.1) — guard akan menolaknya.
 * @param {string} [opts.label] label untuk pesan error guard
 * @param {object} [opts.headers] header tambahan
 * @param {number} [opts.timeoutMs] default 120000
 */
function formatByteLimit(bytes) {
  const n = Number(bytes || 0);
  if (n < 1048576) return `${Math.max(1, Math.round(n / 1024))} KB`;
  return `${Math.round(n / 1048576)} MB`;
}

async function downloadBuffer(fileUrl, redirectsOrOpts = 0, maybeOpts = {}) {
  const opts = (redirectsOrOpts && typeof redirectsOrOpts === 'object') ? redirectsOrOpts : maybeOpts;
  const redirects = (redirectsOrOpts && typeof redirectsOrOpts === 'object') ? 0 : (redirectsOrOpts || 0);
  if (redirects > 5) throw new Error('Too many redirects');

  const maxBytes = Number(opts.maxBytes || DEFAULT_MAX_DOWNLOAD_BYTES);

  let target = fileUrl;
  if (opts.guardPublic) {
    const { assertPublicHttpUrl } = getUrlGuard();
    target = await assertPublicHttpUrl(fileUrl, opts.label || 'url');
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
    try { parsed = new URL(target); }
    catch { return finishReject(new Error('Invalid fileUrl')); }

    const lib = parsed.protocol === 'https:' ? https : http;
    const req = lib.get(target, {
      headers: { 'User-Agent': opts.userAgent || 'bunnyjellycatWorkerClient/1.0', ...opts.headers },
      timeout: opts.timeoutMs || 120000,
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        let next;
        try {
          next = new URL(res.headers.location, target).toString();
        } catch (err) {
          res.resume();
          return finishReject(new Error(`Invalid redirect location: ${err.message}`));
        }
        res.resume();
        return downloadBuffer(next, redirects + 1, opts).then(finishResolve, finishReject);
      }

      if (res.statusCode !== 200) {
        res.resume();
        return finishReject(new Error(`Download HTTP ${res.statusCode}`));
      }

      // Tolak lebih awal bila server mengaku ukuran melebihi cap.
      const declared = Number(res.headers['content-length']);
      if (Number.isFinite(declared) && declared > maxBytes) {
        res.resume();
        return finishReject(new Error(`File terlalu besar (${formatByteLimit(declared)} > ${formatByteLimit(maxBytes)})`));
      }

      const chunks = [];
      let total = 0;
      res.on('data', (chunk) => {
        if (settled) return;
        total += chunk.length;
        if (total > maxBytes) {
          finishReject(new Error(`Download melebihi batas ${formatByteLimit(maxBytes)}`));
          res.destroy();
          req.destroy();
          return;
        }
        chunks.push(chunk);
      });
      res.on('end', () => {
        finishResolve(Buffer.concat(chunks));
      });
      res.on('error', (err) => finishReject(err));
    });

    req.on('timeout', () => {
      finishReject(new Error('Download timeout'));
      req.destroy();
    });
    req.on('error', (err) => finishReject(err));
  });
}

/**
 * Download URL eksternal (bukan file worker lokal) dengan SSRF guard +
 * byte cap. Untuk thumbnail dari metadata video (URL dikontrol pengunggah
 * video) dan URL eksternal lain yang akan dikirim ke Discord.
 */
function downloadPublicBuffer(fileUrl, opts = {}) {
  return downloadBuffer(fileUrl, { ...opts, guardPublic: true });
}

function isLoopbackHost(hostname) {
  const h = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '');
  return h === '127.0.0.1' || h === 'localhost' || h === '::1';
}

function isLocalWorkerOrigin(u, local) {
  if (isLoopbackHost(u.hostname)) return true;
  const allowedOrigins = new Set([local.origin]);
  for (const base of [process.env.PUBLIC_URL, process.env.WORKER_PUBLIC_URL, process.env.LOCAL_WORKER_URL]) {
    if (!base) continue;
    try { allowedOrigins.add(new URL(base).origin); } catch {}
  }
  if (allowedOrigins.has(u.origin)) return true;
  // When PUBLIC_URL / WORKER_PUBLIC_URL are unset in embedded mode, allow
  // rewriting explicit /worker-api/files/* URLs targeting the local worker port.
  if (!process.env.PUBLIC_URL && !process.env.WORKER_PUBLIC_URL) {
    const expectedPort = local.port || String(process.env.WORKER_PORT || CONFIG_PORT);
    if (u.pathname.startsWith('/worker-api/files/') && String(u.port || '') === String(expectedPort)) {
      return true;
    }
  }
  return false;
}

function localDownloadUrl(fileUrl) {
  if (String(process.env.WORKER_MODE || '').toLowerCase() === 'remote') return fileUrl;
  try {
    const u = new URL(fileUrl);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return fileUrl;
    if (u.pathname.startsWith('/worker-api/files/') || u.pathname.startsWith('/files/')) {
      // WORKER_PORT (bila diset) didahulukan demi kompatibilitas ss.js lama;
      // selain itu pakai PORT terpusat dari config.js (default 2105).
      const localBase = (process.env.LOCAL_WORKER_URL || `http://127.0.0.1:${process.env.WORKER_PORT || CONFIG_PORT}/worker-api`).replace(/\/$/, '');
      const local = new URL(localBase);
      if (!isLocalWorkerOrigin(u, local)) return fileUrl;
      const filePath = u.pathname.startsWith('/worker-api/') ? u.pathname.replace(/^\/worker-api/, '') : u.pathname;
      return `${local.origin}${local.pathname.replace(/\/$/, '')}${filePath}${u.search}`;
    }
  } catch {}
  return fileUrl;
}

async function sendFileOrLink(statusMsg, result = {}, label = 'FILE') {
  const fileUrl = result.fileUrl || result.url;
  if (!fileUrl) {
    await statusMsg.edit(codeBlock(`❌ ${label}: worker tidak mengembalikan fileUrl`));
    return { uploaded: false };
  }

  const sizeMb = Number(result.sizeMb || 0);
  if (sizeMb > 25) {
    await statusMsg.edit(codeBlock(`✅ ${label} done, tapi file > 25MB (${fmtSize(sizeMb)})\n${fileUrl}`));
    return { uploaded: false };
  }

  await statusMsg.edit(codeBlock(`✅ ${label} done (${fmtSize(sizeMb)}) — uploading...`));

  try {
    const buf = await downloadBuffer(localDownloadUrl(fileUrl));
    const filename = result.fileName || result.filename || `${label.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${Date.now()}.${extFromUrl(fileUrl)}`;
    await statusMsg.channel.send({ files: [{ attachment: buf, name: filename }] });
    await statusMsg.delete().catch(() => {});
    return { uploaded: true };
  } catch (err) {
    await statusMsg.edit(codeBlock(`✅ ${label} done, tapi upload gagal: ${err.message}\n${fileUrl}`));
    return { uploaded: false };
  }
}

async function submitAndPoll(message, label, submitter, onDone, timeoutMs = 900000) {
  if (!worker.isConfigured()) {
    return message.channel.send(codeBlock('❌ Worker belum siap. Pastikan embedded worker sudah mounted dan WORKER_SECRET ada di .env.'));
  }

  const statusMsg = await message.channel.send(codeBlock(`⏳ Submitting ${label}...`));
  let jobId = null;

  try {
    const submitted = await submitter(worker);
    if (!submitted || !submitted.success || !submitted.jobId) {
      throw new Error(submitted?.error || 'Worker tidak mengembalikan jobId');
    }

    jobId = submitted.jobId;
    await statusMsg.edit(codeBlock(`⏳ ${label} queued\nJob ID: ${jobId}`));

    const job = await worker.pollJob(jobId, { intervalMs: 2500, timeoutMs });
    const result = job.result || {};

    if (typeof onDone === 'function') {
      return await onDone(result, statusMsg, worker, jobId, job);
    }

    const edited = await statusMsg.edit(codeBlock(JSON.stringify(result, null, 2)));
    try { await worker.deleteJob(jobId); } catch {}
    return edited;
  } catch (err) {
    if (jobId) {
      try { await worker.deleteJob(jobId); } catch {}
    }
    console.error(`[WorkerJobUtils] ${label} error:`, err);
    return statusMsg.edit(codeBlock(`❌ ${label} error: ${err.message}`));
  }
}

// ── Jalur download dl/mp3/mp4/meta/scrape (#17) ─────────────────────────────
// Satu-satunya salinan runDownload. Dulu identik di 5 file (221 baris each).
// Dead branch `screenshot` sudah dihapus — screenshot ditangani ss.js.

async function pollAndReport(jobId, statusMsg, label) {
  const maxWait = 10 * 60 * 1000;
  const interval = 3000;
  const start = Date.now();
  let dots = 0;

  while (true) {
    await new Promise(r => setTimeout(r, interval));
    dots = (dots + 1) % 4;
    const elapsed = Math.round((Date.now() - start) / 1000);
    try { await statusMsg.edit(`\`\`\`\n⏳ ${label} — processing${'.'.repeat(dots + 1)}\n   Elapsed: ${fmtDuration(elapsed)}\n\`\`\``); } catch {}

    let data;
    try { data = await worker.getJob(jobId); } catch (e) { throw new Error(`Gagal cek status: ${e.message}`); }

    const job = data.job;
    if (!job) throw new Error('Job tidak ditemukan');
    if (job.status === 'done')      return job;
    if (job.status === 'failed')    throw new Error(job.error || 'Job gagal');
    if (job.status === 'cancelled') throw new Error('Job dibatalkan');
    if (Date.now() - start > maxWait) throw new Error('Timeout');
  }
}

/**
 * Jalur download bersama untuk dl / mp3 / mp4 / meta / scrape.
 * @param {object} message pesan Discord
 * @param {string} url URL target
 * @param {'audio'|'video'|'metadata'|'scrape'} type tipe job
 * @param {object} [opts] opsi job (audioFormat / format / maxHeight / selector / ...)
 */
async function runDownloadJob(message, url, type, opts = {}) {
  if (!worker || !worker.isConfigured())
    return message.channel.send('```❌ Worker belum dikonfigurasi. Set WORKER_URL dan WORKER_SECRET di .env```');

  if (!isUrl(url))
    return message.channel.send('```❌ URL tidak valid```');

  if (!['audio', 'video', 'metadata', 'scrape'].includes(type)) {
    return message.channel.send(`\`\`\`❌ Tipe job tidak didukung: ${type}\`\`\``);
  }

  // #5 sisi command: validasi format + clamp parameter SEBELUM submit job.
  const jobOpts = clampJobOpts(opts);
  if (type === 'audio' && jobOpts.audioFormat !== undefined) {
    const v = validateMediaFormat('audio', jobOpts.audioFormat);
    if (!v.ok) return message.channel.send(`\`\`\`❌ ${v.error}\`\`\``);
    jobOpts.audioFormat = v.format;
  }
  if (type === 'video' && jobOpts.format !== undefined) {
    const v = validateMediaFormat('video', jobOpts.format);
    if (!v.ok) return message.channel.send(`\`\`\`❌ ${v.error}\`\`\``);
    jobOpts.format = v.format;
  }

  const statusMsg = await message.channel.send(
    `\`\`\`\n⏳ Submitting ${type}...\n   ${url.slice(0, 60)}${url.length > 60 ? '…' : ''}\n\`\`\``
  );

  let jobId = null;

  try {
    let submitResult;
    if (type === 'audio')      submitResult = await worker.submitAudio(url, jobOpts);
    else if (type === 'video') submitResult = await worker.submitVideo(url, jobOpts);
    else if (type === 'metadata')   submitResult = await worker.submitMetadata(url);
    else if (type === 'scrape')     submitResult = await worker.submitScrape(url, jobOpts);

    if (!submitResult.success)
      return statusMsg.edit(`\`\`\`❌ Gagal submit: ${submitResult.error || 'Unknown'}\`\`\``);

    jobId = submitResult.jobId;
    await statusMsg.edit(`\`\`\`\n⏳ Job queued — ID: ${jobId}\n   Waiting..\n\`\`\``);

    const job = await pollAndReport(jobId, statusMsg, type.toUpperCase());
    const r = job.result || {};

    if (type === 'metadata') {
      const viewCount = r.viewCount ?? r.view_count;
      let msg = '```\n╭─[ VIDEO INFO ]─────────────────────╮\n\n';
      msg += `  Title    : ${(r.title || '?').slice(0, 50)}\n`;
      msg += `  Channel  : ${r.uploader || r.channel || '?'}\n`;
      msg += `  Duration : ${fmtDuration(r.duration)}\n`;
      msg += `  Views    : ${viewCount != null ? Number(viewCount).toLocaleString() : '?'}\n`;
      if (r.formats && r.formats.length) msg += `  Formats  : ${r.formats.slice(0,4).map(f=>f.formatId||f.format_id||f.ext||'?').join(', ')}\n`;
      msg += '\n╰────────────────────────────────────╯\n```';
      await statusMsg.edit(msg);
      // #12: thumbnail berasal dari metadata video (dikontrol pengunggah) —
      // guard SSRF + byte cap sebelum dikirim sebagai attachment Discord.
      if (r.thumbnail) { try { const buf = await downloadPublicBuffer(r.thumbnail, { maxBytes: THUMBNAIL_MAX_BYTES, label: 'thumbnail' }); await message.channel.send({ files:[{ attachment: buf, name:'thumbnail.jpg' }] }); } catch {} }
      try { await worker.deleteJob(jobId); } catch {}
      return;
    }

    if (type === 'scrape') {
      let out = '';
      if (r.title) out += `Title: ${r.title}\n\n`;
      if (Array.isArray(r.selected) && r.selected.length) {
        out += r.selected.join('\n').slice(0, 1700);
      } else if (typeof r.selected === 'string' && r.selected) {
        out += r.selected.slice(0, 1700);
      } else {
        const body = r.bodyText || r.text || '';
        if (body) out += String(body).slice(0, 1700);
      }
      await statusMsg.edit(`\`\`\`\n╭─[ SCRAPE ]──────────────────────────╮\n\n${out}\n\n╰─────────────────────────────────────╯\n\`\`\``);
      try { await worker.deleteJob(jobId); } catch {}
      return;
    }

    if (!r.fileUrl) return statusMsg.edit('```❌ Worker tidak mengembalikan file```');

    if ((r.sizeMb || 0) > 25) {
      await statusMsg.edit(`\`\`\`\n⚠️ File terlalu besar (${fmtSize(r.sizeMb)}) > 25MB\n   ${r.fileUrl}\n\`\`\``);
      return;
    }

    await statusMsg.edit(`\`\`\`✅ Done (${fmtSize(r.sizeMb)}) — uploading...\`\`\``);
    console.log(`[Worker Command] Uploading ${type} from ${r.fileUrl}`);
    const buf = await downloadBuffer(localDownloadUrl(r.fileUrl));
    const filename = r.fileName || r.filename || `${type}_${Date.now()}.${type === 'audio' ? 'mp3' : 'mp4'}`;
    await message.channel.send({ files:[{ attachment: buf, name: filename }] });
    await statusMsg.delete().catch(()=>{});
    try { await worker.deleteJob(jobId); } catch {}

  } catch (err) {
    if (jobId) {
      try { await worker.deleteJob(jobId); } catch {}
    }
    console.error('[Worker Command] Error:', err);
    try { await statusMsg.edit(`\`\`\`❌ Error: ${err.message}\`\`\``); } catch {}
  }
}

module.exports = {
  codeBlock,
  isUrl,
  fmtSize,
  fmtDuration,
  extFromUrl,
  downloadBuffer,
  downloadPublicBuffer,
  localDownloadUrl,
  sendFileOrLink,
  submitAndPoll,
  pollAndReport,
  runDownloadJob,
  clampInt,
  clampJobOpts,
  validateMediaFormat,
  AUDIO_FORMATS,
  VIDEO_FORMATS,
  CONVERT_FORMATS,
  DEFAULT_MAX_DOWNLOAD_BYTES,
  THUMBNAIL_MAX_BYTES,
};
