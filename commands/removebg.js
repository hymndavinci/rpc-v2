const { getImageFromMessage } = require('../utils/ourinHttp');
const { removeBg } = require('../src/scraper/removebackground');
const { ok, wait, fail } = require('../utils/commandPretty');
module.exports = {
  name: 'removebg', aliases: ['rmbg', 'nobg', 'hapusbg'], description: 'Hapus background gambar', autoDeleteInput: true,
  async execute(message) {
    const loading = await message.channel.send(wait('Remove BG', 'processing image...')).catch(() => null);
    try {
      const buffer = await getImageFromMessage(message);
      const result = await removeBg(buffer);
      if (loading?.delete) await loading.delete().catch(() => {});
      return message.channel.send({ content: ok('Background Removed', [['Output', 'PNG transparent']]), files: [{ attachment: result, name: 'removebg.png' }] });
    } catch (err) {
      if (loading?.edit) return loading.edit(fail('Remove BG gagal', err)).catch(() => {});
      return message.channel.send(fail('Remove BG gagal', err));
    }
  },
};
