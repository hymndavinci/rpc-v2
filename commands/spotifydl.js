const { getJson, sendRemoteFile, argsFrom } = require('../utils/ourinHttp');
const { ok, wait, fail, usage, cleanName } = require('../utils/commandPretty');
module.exports = {
  name: 'spotifydl', aliases: ['spdl', 'spotdl', 'spotify'], description: 'Download track Spotify', autoDeleteInput: true,
  async execute(message, args = []) {
    const url = argsFrom(args);
    if (!url) return message.channel.send(usage('.spdl <spotify track url>', '.spdl https://open.spotify.com/track/...'));
    if (!/open\.spotify\.com\/track/i.test(url)) return message.channel.send(fail('Spotify Downloader', 'URL Spotify track invalid'));
    const loading = await message.channel.send(wait('Spotify Downloader', 'ngambil track...')).catch(() => null);
    try {
      const data = await getJson(`https://api.nexray.web.id/downloader/v1/spotify?url=${encodeURIComponent(url)}`);
      const r = data?.result; if (!r?.url) throw new Error('API Spotify gagal');
      const artist = Array.isArray(r.artist) ? r.artist.join(', ') : (r.artist || 'unknown');
      if (loading?.delete) await loading.delete().catch(() => {});
      return sendRemoteFile(message, r.url, `${cleanName(`${artist} - ${r.title || 'spotify'}`)}.mp3`, ok('Spotify Track Ready', [['Title', r.title || 'Spotify'], ['Artist', artist]]));
    } catch (err) {
      if (loading?.edit) return loading.edit(fail('Spotify gagal', err)).catch(() => {});
      return message.channel.send(fail('Spotify gagal', err));
    }
  },
};
