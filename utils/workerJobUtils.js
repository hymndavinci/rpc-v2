/**
 * utils/workerJobUtils.js
 * Helper untuk command-command worker di server 1.
 * Jangan isi file ini dengan workerClient langsung; workerClient tetap di utils/workerClient.js.
 */

const http = require('http');
const https = require('https');
const path = require('path');
const worker = require('./workerClient');

function codeBlock(text = '') {
  const safe = String(text).replace(/```/g, "''' ").slice(0, 3900);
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

function extFromUrl(fileUrl, fallback = 'bin') {
  try {
    const clean = new URL(fileUrl).pathname;
    const ext = path.extname(clean).replace('.', '').toLowerCase();
    return ext || fallback;
  } catch {
    return fallback;
  }
}

function downloadBuffer(fileUrl, redirects = 0) {
  return new Promise((resolve, reject) => {
    if (redirects > 5) return reject(new Error('Too many redirects'));

    let parsed;
    try { parsed = new URL(fileUrl); }
    catch { return reject(new Error('Invalid fileUrl')); }

    const lib = parsed.protocol === 'https:' ? https : http;
    const req = lib.get(fileUrl, {
      headers: { 'User-Agent': 'HymnPlusWorkerClient/1.0' },
      timeout: 120000,
    }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        const next = new URL(res.headers.location, fileUrl).toString();
        res.resume();
        return downloadBuffer(next, redirects + 1).then(resolve, reject);
      }

      if (res.statusCode !== 200) {
        res.resume();
        return reject(new Error(`Download HTTP ${res.statusCode}`));
      }

      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    });

    req.on('timeout', () => req.destroy(new Error('Download timeout')));
    req.on('error', reject);
  });
}

function localDownloadUrl(fileUrl) {
  try {
    const u = new URL(fileUrl);
    if (u.pathname.startsWith('/worker-api/files/') || u.pathname.startsWith('/files/')) {
      const localBase = (process.env.LOCAL_WORKER_URL || `http://127.0.0.1:${process.env.PORT || 2105}/worker-api`).replace(/\/$/, '');
      const local = new URL(localBase);
      const path = u.pathname.startsWith('/worker-api/') ? u.pathname.replace(/^\/worker-api/, '') : u.pathname;
      return `${local.origin}${local.pathname.replace(/\/$/, '')}${path}${u.search}`;
    }
  } catch {}
  return fileUrl;
}

async function sendFileOrLink(statusMsg, result = {}, label = 'FILE') {
  const fileUrl = result.fileUrl || result.url;
  if (!fileUrl) return statusMsg.edit(codeBlock(`❌ ${label}: worker tidak mengembalikan fileUrl`));

  const sizeMb = Number(result.sizeMb || 0);
  if (sizeMb > 25) {
    return statusMsg.edit(codeBlock(`✅ ${label} done, tapi file > 25MB (${fmtSize(sizeMb)})\n${fileUrl}`));
  }

  await statusMsg.edit(codeBlock(`✅ ${label} done (${fmtSize(sizeMb)}) — uploading...`));

  try {
    const buf = await downloadBuffer(localDownloadUrl(fileUrl));
    const filename = result.fileName || result.filename || `${label.toLowerCase().replace(/[^a-z0-9]+/g, '_')}_${Date.now()}.${extFromUrl(fileUrl)}`;
    await statusMsg.channel.send({ files: [{ attachment: buf, name: filename }] });
    await statusMsg.delete().catch(() => {});
  } catch (err) {
    await statusMsg.edit(codeBlock(`✅ ${label} done, tapi upload gagal: ${err.message}\n${fileUrl}`));
  }
}

async function submitAndPoll(message, label, submitter, onDone, timeoutMs = 900000) {
  if (!worker.isConfigured()) {
    return message.channel.send(codeBlock('❌ Worker belum siap. Pastikan embedded worker sudah mounted dan WORKER_SECRET ada di .env.'));
  }

  const statusMsg = await message.channel.send(codeBlock(`⏳ Submitting ${label}...`));

  try {
    const submitted = await submitter(worker);
    if (!submitted || !submitted.success || !submitted.jobId) {
      throw new Error(submitted?.error || 'Worker tidak mengembalikan jobId');
    }

    const jobId = submitted.jobId;
    await statusMsg.edit(codeBlock(`⏳ ${label} queued\nJob ID: ${jobId}`));

    const job = await worker.pollJob(jobId, { intervalMs: 2500, timeoutMs });
    const result = job.result || {};

    if (typeof onDone === 'function') {
      return onDone(result, statusMsg, worker, jobId, job);
    }

    return statusMsg.edit(codeBlock(JSON.stringify(result, null, 2)));
  } catch (err) {
    console.error(`[WorkerJobUtils] ${label} error:`, err);
    return statusMsg.edit(codeBlock(`❌ ${label} error: ${err.message}`));
  }
}

module.exports = {
  codeBlock,
  isUrl,
  fmtSize,
  downloadBuffer,
  localDownloadUrl,
  sendFileOrLink,
  submitAndPoll,
};
