const axios = require('axios');
const cheerio = require('cheerio');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';
const MOBILE_UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/139.0.0.0 Mobile Safari/537.36';
const TIMEOUT = Number(process.env.OURIN_TIMEOUT_MS || 60000);

function isTikTokUrl(url) {
  return /(?:https?:\/\/)?(?:www\.|vm\.|vt\.|m\.)?tiktok\.com\//i.test(String(url || ''));
}

function firstUrl(...values) {
  for (const value of values.flat(Infinity)) {
    if (!value) continue;
    if (typeof value === 'string' && /^https?:\/\//i.test(value)) return value;
    if (Array.isArray(value)) {
      const found = firstUrl(value);
      if (found) return found;
    }
    if (typeof value === 'object') {
      const found = firstUrl(value.url, value.href, value.link, value.download, value.download_url, value.play, value.music, value.audio, value.mp3);
      if (found) return found;
    }
  }
  return null;
}

function collectUrls(value, out = []) {
  if (!value) return out;
  if (typeof value === 'string') {
    if (/^https?:\/\//i.test(value)) out.push(value);
    return out;
  }
  if (Array.isArray(value)) {
    value.forEach(v => collectUrls(v, out));
    return out;
  }
  if (typeof value === 'object') {
    Object.values(value).forEach(v => collectUrls(v, out));
  }
  return out;
}

function uniq(arr) {
  return [...new Set(arr.filter(Boolean))];
}

function videoOnlyUrls(urls = []) {
  return uniq(urls).filter(u => {
    if (!/^https?:\/\//i.test(u)) return false;
    if (/\.mp3|music|audio|sound|m4a|mp3/i.test(u)) return false;
    return true;
  });
}

function looksImageUrl(u = '') {
  return /\.(jpe?g|png|webp)(?:[?#].*)?$/i.test(u) || /image|photo|slide/i.test(u);
}

function cleanTitle(title) {
  return String(title || 'TikTok').replace(/[\r\n]+/g, ' ').trim().slice(0, 180) || 'TikTok';
}

async function fromNexray(url) {
  const res = await axios.get('https://api.nexray.web.id/downloader/tiktok', {
    params: { url },
    timeout: TIMEOUT,
    headers: { 'User-Agent': UA, Accept: 'application/json' },
    validateStatus: () => true,
  });
  if (res.status < 200 || res.status >= 300) throw new Error(`nexray HTTP ${res.status}`);
  const data = res.data;
  const r = data?.result || data?.data || data;
  if (!r) throw new Error('nexray empty');

  const all = uniq(collectUrls(r));
  const audio = firstUrl(
    r.music, r.audio, r.music_url, r.audio_url, r.mp3, r.sound, r.sound_url,
    r?.data?.music, r?.data?.audio, r?.result?.music
  ) || all.find(u => /\.mp3|music|audio|sound/i.test(u));

  const dataStringVideo = typeof r.data === 'string' ? r.data : null;
  const videoCandidates = videoOnlyUrls([
    dataStringVideo,
    r.nowm, r.no_watermark, r.no_watermark_hd, r.video, r.play, r.hdplay, r.wmplay,
    r.url, r.download_url, r?.data?.nowm, r?.data?.video,
    all.filter(u => (/\.mp4|video|play|download/i.test(u) && !looksImageUrl(u)))
  ].flat(Infinity));
  let video = firstUrl(videoCandidates);

  let slides = [];
  for (const key of ['images', 'image', 'image_post', 'imagePost', 'photo', 'photos', 'slides', 'carousel', 'album', 'data']) {
    const v = r[key];
    if (Array.isArray(v)) slides.push(...collectUrls(v));
    else if (v && typeof v === 'object' && /image|photo|slide|carousel|album/i.test(key)) slides.push(...collectUrls(v));
  }
  slides.push(...all.filter(looksImageUrl));
  slides = uniq(slides).filter(u => !/\.mp3|\.mp4|music|audio|sound|avatar|cover/i.test(u));
  if (typeof r.data === 'string' && looksImageUrl(r.data)) slides.push(r.data);
  slides = uniq(slides);

  return {
    provider: 'nexray',
    title: cleanTitle(r.title || r.desc || r.caption || r.description),
    author: r.author?.username || r.author || r.nickname || r.creator || '',
    video,
    videoCandidates,
    audio,
    slides,
    raw: data,
  };
}

async function fromMusicalDown(url) {
  const page = await axios.get('https://musicaldown.com/en', {
    timeout: TIMEOUT,
    headers: { 'User-Agent': MOBILE_UA },
    validateStatus: () => true,
  });
  if (page.status < 200 || page.status >= 300) throw new Error(`musicaldown page HTTP ${page.status}`);
  const $ = cheerio.load(page.data);
  const payload = {};
  $('#submit-form input').each((_, el) => {
    const name = $(el).attr('name');
    const value = $(el).attr('value');
    if (name) payload[name] = value || '';
  });
  const emptyKey = Object.keys(payload).find(k => !payload[k]);
  if (emptyKey) payload[emptyKey] = url;
  else payload.url = url;

  const cookie = Array.isArray(page.headers['set-cookie']) ? page.headers['set-cookie'].join('; ') : '';
  const dl = await axios.post('https://musicaldown.com/download', new URLSearchParams(payload).toString(), {
    timeout: TIMEOUT,
    headers: {
      'content-type': 'application/x-www-form-urlencoded; charset=UTF-8',
      cookie,
      origin: 'https://musicaldown.com',
      referer: 'https://musicaldown.com/',
      'user-agent': MOBILE_UA,
    },
    validateStatus: () => true,
  });
  if (dl.status < 200 || dl.status >= 300) throw new Error(`musicaldown HTTP ${dl.status}`);

  const $$ = cheerio.load(dl.data);
  const downloads = [];
  $$('a.download').each((_, el) => {
    downloads.push({
      type: String($$(el).data('event') || '').replace('_download_click', ''),
      label: $$(el).text().trim(),
      url: $$(el).attr('href'),
    });
  });

  const videoCandidates = videoOnlyUrls(downloads
    .filter(d => /video|mp4|without/i.test(`${d.type} ${d.label}`) && !/mp3|audio|music/i.test(`${d.type} ${d.label}`))
    .map(d => d.url));

  return {
    provider: 'musicaldown',
    title: cleanTitle($$('.video-desc').text()),
    author: $$('.video-author b').text().trim(),
    video: firstUrl(videoCandidates),
    videoCandidates,
    audio: firstUrl(downloads.filter(d => /mp3|audio|music/i.test(`${d.type} ${d.label}`))),
    slides: [],
    raw: { downloads },
  };
}

async function fromSaveTT(url) {
  const tokenRes = await axios.get('https://savett.cc/en1/download', {
    timeout: TIMEOUT,
    headers: { 'User-Agent': MOBILE_UA },
    validateStatus: () => true,
  });
  if (tokenRes.status < 200 || tokenRes.status >= 300) throw new Error(`savett page HTTP ${tokenRes.status}`);
  const csrf = String(tokenRes.data).match(/name="csrf_token" value="([^"]+)"/)?.[1];
  const cookie = Array.isArray(tokenRes.headers['set-cookie']) ? tokenRes.headers['set-cookie'].map(v => v.split(';')[0]).join('; ') : '';
  if (!csrf) throw new Error('savett csrf missing');

  const res = await axios.post('https://savett.cc/en1/download', `csrf_token=${encodeURIComponent(csrf)}&url=${encodeURIComponent(url)}`, {
    timeout: TIMEOUT,
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      Origin: 'https://savett.cc',
      Referer: 'https://savett.cc/en1/download',
      Cookie: cookie,
      'User-Agent': MOBILE_UA,
    },
    validateStatus: () => true,
  });
  if (res.status < 200 || res.status >= 300) throw new Error(`savett HTTP ${res.status}`);

  const $ = cheerio.load(res.data);
  const mp3 = [];
  const nowm = [];
  $('#formatselect option').each((_, el) => {
    const label = $(el).text().toLowerCase();
    const raw = $(el).attr('value');
    if (!raw) return;
    try {
      const json = JSON.parse(raw.replace(/&quot;/g, '"'));
      const urls = collectUrls(json.URL || json.url || json);
      if (label.includes('mp3')) mp3.push(...urls);
      if (label.includes('mp4') && !label.includes('watermark')) nowm.push(...urls);
    } catch {}
  });

  const slides = [];
  $('.carousel-item[data-data]').each((_, el) => {
    try {
      const json = JSON.parse($(el).attr('data-data').replace(/&quot;/g, '"'));
      slides.push(...collectUrls(json.URL || json.url || json));
    } catch {}
  });
  $('img').each((_, el) => {
    const src = $(el).attr('src') || $(el).attr('data-src');
    if (src && /^https?:\/\//i.test(src) && /tikcdn|tiktok|muscdn|image|photo/i.test(src)) slides.push(src);
  });

  return {
    provider: 'savett',
    title: cleanTitle($('#video-info h3').first().text()),
    author: $('#video-info h3').first().text().trim(),
    video: firstUrl(videoOnlyUrls(nowm)),
    videoCandidates: videoOnlyUrls(nowm),
    audio: firstUrl(mp3),
    slides: uniq(slides).filter(u => !/avatar|cover|logo|svg/i.test(u)),
    raw: { mp3, nowm, slides },
  };
}

function hasUsableMedia(result, mode = 'video') {
  if (!result) return false;
  if (mode === 'audio') return Boolean(result.audio);
  return Boolean(result.video || result.videoCandidates?.length || result.slides?.length);
}

async function tiktokDownloadAll(url, mode = 'video') {
  if (!isTikTokUrl(url)) throw new Error('URL TikTok invalid');
  const providers = mode === 'audio'
    ? [fromNexray, fromMusicalDown, fromSaveTT]
    : [fromNexray, fromSaveTT, fromMusicalDown];
  const results = [];
  const errors = [];

  for (const provider of providers) {
    try {
      const result = await provider(url);
      if (result) results.push(result);
    } catch (err) {
      errors.push(`${provider.name}: ${err.message}`);
    }
  }

  if (results.length) return results;
  throw new Error(errors.join(' | ') || 'semua provider gagal');
}

async function tiktokDownload(url, mode = 'video') {
  if (!isTikTokUrl(url)) throw new Error('URL TikTok invalid');
  const providers = mode === 'audio'
    ? [fromNexray, fromMusicalDown, fromSaveTT]
    : [fromNexray, fromSaveTT, fromMusicalDown];
  const results = [];
  const errors = [];

  for (const provider of providers) {
    try {
      const result = await provider(url);
      if (result) {
        if (hasUsableMedia(result, mode)) return result;
        results.push(result);
      }
    } catch (err) {
      errors.push(`${provider.name}: ${err.message}`);
    }
  }

  if (results.length) return results[0];
  throw new Error(errors.join(' | ') || 'semua provider gagal');
}

module.exports = { tiktokDownload, tiktokDownloadAll, isTikTokUrl };
