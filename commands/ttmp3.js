const { sendRemoteFile, argsFrom } = require('../utils/ourinHttp');
const { tiktokDownload, isTikTokUrl } = require('../utils/tiktokDownloader');
const { ok, wait, fail, usage } = require('../utils/commandPretty');

module.exports = {
  name: 'ttmp3',
  aliases: ['ttaudio', 'tiktokaudio', 'ttmusic', 'tiktokmusic'],
  description: 'Download audio TikTok pakai multi-provider fallback',
  autoDeleteInput: true,
  async execute(message, args = []) {
    const url = argsFrom(args);
    if (!url) return message.channel.send(usage('.ttmp3 <url TikTok>', '.ttmp3 https://vt.tiktok.com/...'));
    if (!isTikTokUrl(url)) return message.channel.send(fail('TikTok Audio', 'URL TikTok invalid'));

    const loading = await message.channel.send(wait('TikTok Audio', 'ngambil audio...')).catch(() => null);
    try {
      const result = await tiktokDownload(url, 'audio');
      if (!result.audio) throw new Error(`audio tidak ketemu. Provider terakhir: ${result.provider || '-'}`);
      const title = result.title || 'TikTok Audio';
      const rows = [
        ['Title', title.slice(0, 120)],
        ['Author', result.author || '-'],
        ['Provider', result.provider || '-'],
        ['Format', 'MP3']
      ];
      if (loading?.delete) loading.delete().catch(() => {});
      return sendRemoteFile(message, result.audio, `tiktok-audio-${Date.now()}.mp3`, ok('TikTok Audio Ready', rows));
    } catch (err) {
      if (loading?.edit) return loading.edit(fail('TikTok Audio gagal', err)).catch(() => {});
      return message.channel.send(fail('TikTok Audio gagal', err));
    }
  },
};
