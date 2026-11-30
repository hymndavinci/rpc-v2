const { getImageFromMessage, uploadToTmpFiles, getJson, sendRemoteFile } = require('../utils/ourinHttp');
const { ok, wait, fail } = require('../utils/commandPretty');
module.exports = {
  name: 'hd', aliases: ['remini', 'enhance', 'upscale'], description: 'Enhance/upscale gambar', autoDeleteInput: true,
  async execute(message) {
    const loading = await message.channel.send(wait('HD / Remini', 'upload image...')).catch(() => null);
    try {
      const buffer = await getImageFromMessage(message);
      const imgUrl = await uploadToTmpFiles(buffer, 'image.jpg', 'image/jpeg');
      if (loading?.edit) await loading.edit(wait('HD / Remini', 'enhance image...')).catch(() => {});
      const data = await getJson(`https://api-faa.my.id/faa/hdv4?image=${encodeURIComponent(imgUrl)}`);
      const out = data?.result?.image_upscaled || data?.image_upscaled;
      if (!out) throw new Error('API HD gagal');
      if (loading?.delete) await loading.delete().catch(() => {});
      return sendRemoteFile(message, out, 'remini-hd.png', ok('HD Image Ready', [['Mode', 'Enhance / Upscale'], ['Input', 'reply image']]));
    } catch (err) {
      if (loading?.edit) return loading.edit(fail('HD gagal', err)).catch(() => {});
      return message.channel.send(fail('HD gagal', err));
    }
  },
};
