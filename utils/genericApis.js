const { sendRemoteFile, pickExt, getJson: getJsonSafe } = require('./ourinHttp');
const { ok, fail, wait, usage } = require('./commandPretty');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/124 Safari/537.36';
const MAX_ITEMS = Number(process.env.DOWNLOAD_MAX_ITEMS || 5);

function flatUrls(input, out = []) {
  if (!input) return out;
  if (typeof input === 'string') {
    const matches = input.match(/https?:\/\/[^\s"'<>\\]+/g);
    if (matches) out.push(...matches.map(x => x.replace(/[),.;]+$/g, '')));
    return out;
  }
  if (Array.isArray(input)) { input.forEach(x => flatUrls(x, out)); return out; }
  if (typeof input === 'object') { Object.values(input).forEach(x => flatUrls(x, out)); return out; }
  return out;
}
function uniq(arr) { return [...new Set(arr.filter(Boolean))]; }
function mediaUrls(json) { return uniq(flatUrls(json)).filter(u => !/\.js(\?|$)|\.css(\?|$)|google|schema\.org|w3\.org/i.test(u)); }
function likelyMedia(u) { return /\.(mp4|mov|m4v|webm|mp3|m4a|wav|ogg|jpg|jpeg|png|webp|gif)(\?|$)/i.test(u) || /(cdn|media|video|audio|image|download|dl|fbcdn|cdninstagram|pinimg|tiktokcdn)/i.test(u); }
function providerName(endpoint) { try { return new URL(endpoint).hostname.replace(/^api\./, ''); } catch { return endpoint; } }
// Guard SSRF + byte cap (#12-lanjutan): sebelumnya getJson memakai axios
// langsung tanpa validasi URL dan tanpa batas ukuran — URL internal
// (127.0.0.1, 169.254.169.254) bisa dibaca dan respons raksasa dibuffer ke
// RAM. Sekarang didelegasikan ke ourinHttp.getJson (Area 2): assertPublicHttpUrl
// di URL awal + tiap hop redirect, byte cap 10 MB saat streaming, timeout
// sama (OURIN_TIMEOUT_MS, default 60 dtk).
// Bentuk hasil tidak berubah bagi pemanggil: objek JSON ter-parse; error
// non-2xx tetap `HTTP <status>`. Satu-satunya perbedaan: respons 2xx yang
// BUKAN JSON kini throw (SyntaxError dari JSON.parse) alih-alih mengembalikan
// string mentah — kedua pemanggil (tryApis, ocr.js) menangkap error per
// endpoint dan lanjut ke provider berikutnya, jadi perilaku luarnya sama
// (endpoint non-JSON dilewati).
async function getJson(url) {
  return getJsonSafe(url, { Accept: 'application/json,text/plain,*/*' });
}
async function tryApis(urls) {
  const errors = [];
  for (const endpoint of urls) {
    try {
      const data = await getJson(endpoint);
      const urls = mediaUrls(data).filter(likelyMedia);
      if (urls.length) return { provider: providerName(endpoint), data, urls };
      errors.push(`${providerName(endpoint)}: no media`);
    } catch (e) { errors.push(`${providerName(endpoint)}: ${e.message}`); }
  }
  throw new Error(errors.slice(0, 4).join(' | ') || 'semua provider gagal');
}
function titleFromData(data, fallback = '-') {
  const candidates = [data?.title, data?.result?.title, data?.data?.title, data?.desc, data?.result?.desc, data?.caption, data?.result?.caption];
  return String(candidates.find(Boolean) || fallback).replace(/[\r\n]+/g, ' ').slice(0, 120);
}
async function sendFirstMedia(message, result, baseName, caption, extraRows = []) {
  const urls = result.urls.slice(0, MAX_ITEMS);
  const rows = [
    ['Provider', result.provider || '-'],
    ['Items', `${urls.length}/${result.urls.length}`],
    ...extraRows,
  ];
  const header = ok(caption || baseName, rows, result.urls.length > urls.length ? `Dibatasi DOWNLOAD_MAX_ITEMS=${MAX_ITEMS}` : '');
  for (let i = 0; i < urls.length; i++) {
    const ext = pickExt(urls[i], /mp3|audio/i.test(baseName) ? 'mp3' : /image|photo|pin/i.test(baseName) ? 'jpg' : 'mp4');
    await sendRemoteFile(message, urls[i], `${baseName}-${Date.now()}-${i + 1}.${ext}`, i === 0 ? header : '');
  }
}
async function runMediaCommand({ message, args = [], title, usageText, example, urlRegex, endpoints, baseName, caption }) {
  const input = Array.isArray(args) ? args.join(' ').trim() : String(args || '').trim();
  if (!input) return message.channel.send(usage(usageText, example));
  const url = input.split(/\s+/).find(x => /^https?:\/\//i.test(x)) || input;
  if (urlRegex && !urlRegex.test(url)) return message.channel.send(fail(title, 'URL invalid'));
  const loading = await message.channel.send(wait(title, 'ngambil media...')).catch(() => null);
  try {
    const q = encodeURIComponent(url);
    const result = await tryApis(endpoints.map(fn => typeof fn === 'function' ? fn(q, url) : String(fn).replace('{url}', q)));
    if (loading?.delete) await loading.delete().catch(() => {});
    return sendFirstMedia(message, result, baseName, caption || `${title} Ready`, [['Title', titleFromData(result.data)]]);
  } catch (err) {
    if (loading?.edit) return loading.edit(fail(`${title} gagal`, err)).catch(() => {});
    return message.channel.send(fail(`${title} gagal`, err));
  }
}
module.exports = { tryApis, sendFirstMedia, mediaUrls, likelyMedia, getJson, runMediaCommand, UA };
