const { getInputFile, uploadMany, formatMirrorResult, sizeHuman } = require('../utils/mirrorUtils');
const { wait, fail } = require('../utils/commandPretty');
module.exports = {
  name: 'imghost', aliases: ['imagehost', 'imgmirror'], autoDeleteInput: true, description: 'Upload gambar ke Telegraph/Catbox/TmpFiles',
  async execute(message, args = []) {
    const loading = await message.channel.send(wait('Image Host', 'ambil gambar...')).catch(() => null);
    try {
      const file = await getInputFile(message, args);
      if (loading?.edit) await loading.edit(wait('Image Host', `upload ${file.filename} (${sizeHuman(file.size)})...`)).catch(() => {});
      const results = await uploadMany(file, ['telegraph', 'catbox', 'tmpfiles']);
      if (loading?.delete) await loading.delete().catch(() => {});
      return message.channel.send(formatMirrorResult(file, results, 'Image Mirrors'));
    } catch (err) {
      if (loading?.edit) return loading.edit(fail('Image Host gagal', err)).catch(() => {});
      return message.channel.send(fail('Image Host gagal', err));
    }
  },
};
