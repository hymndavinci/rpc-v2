const { sendRemoteFile, sendRemoteFilesBatch, sendRemoteVideoRaw, pickExt, argsFrom } = require('../utils/ourinHttp');
const { tiktokDownloadAll, isTikTokUrl } = require('../utils/tiktokDownloader');
const { ok, wait, fail, usage } = require('../utils/commandPretty');

module.exports = {
  name: 'tiktok',
  aliases: ['tt', 'ttmp4', 'tiktokdl'],
  description: 'Download TikTok video/slide tanpa watermark pakai multi-provider fallback',
  autoDeleteInput: true,
  async execute(message, args = []) {
    const url = argsFrom(args);
    if (!url) return message.channel.send(usage('.tt <url TikTok>', '.tt https://vt.tiktok.com/...'));
    if (!isTikTokUrl(url)) return message.channel.send(fail('TikTok Downloader', 'URL TikTok invalid'));

    const loading = await message.channel.send(wait('TikTok Downloader', 'ngambil media...')).catch(() => null);
    try {
      const results = await tiktokDownloadAll(url, 'video');
      const primary = results.find(r => r.video || r.videoCandidates?.length || r.slides?.length) || results[0] || {};
      const title = primary.title || 'TikTok';
      const rows = [
        ['Title', title.slice(0, 120)],
        ['Author', primary.author || '-'],
        ['Provider', results.map(r => r.provider).filter(Boolean).join(', ') || '-']
      ];

      for (const result of results) {
        const candidates = result.videoCandidates?.length ? result.videoCandidates : [result.video].filter(Boolean);
        if (!candidates.length) continue;
        try {
          if (loading?.delete) loading.delete().catch(() => {});
          return await sendRemoteVideoRaw(
            message,
            candidates,
            `tiktok-video-${Date.now()}.mp4`,
            ok('TikTok Video Ready', rows, 'OURIN-style: kirim MP4 asli provider tanpa ffmpeg')
          );
        } catch (err) {
          // Provider sering ngasih mp4 audio-only. Skip dan coba provider/kandidat lain.
        }
      }

      for (const result of results) {
        if (Array.isArray(result.slides) && result.slides.length) {
          const slides = [...new Set(result.slides)].filter(Boolean);
          if (loading?.delete) loading.delete().catch(() => {});
          const content = ok('TikTok Slide Ready', [
            ...rows,
            ['Type', 'photo carousel'],
            ['Slides', `${slides.length}`]
          ], 'Gambar dikirim batch max 10 attachment per message');
          const items = slides.map((u, i) => ({ url: u, name: `tiktok-slide-${String(i + 1).padStart(2, '0')}.${pickExt(u, 'jpg')}` }));
          await sendRemoteFilesBatch(message, items, content, 10);
          return;
        }
      }

      if (loading?.edit) return loading.edit(fail('TikTok Downloader', 'video kosong/audio-only dari semua provider. Pakai .ttmp3 kalau memang butuh audio.')).catch(() => {});
    } catch (err) {
      if (loading?.edit) return loading.edit(fail('TikTok gagal', err)).catch(() => {});
      return message.channel.send(fail('TikTok gagal', err));
    }
  },
};
