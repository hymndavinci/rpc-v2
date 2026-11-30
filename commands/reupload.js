/**
 * reupload.js — klaster upload (#32a).
 *
 * File ini adalah rumah bersama template command upload:
 * - `createMirrorCommand` dipakai reupload + mirror (mirror adalah alias
 *   perilaku reupload: provider sama persis, hanya label/usage berbeda).
 * - `createSingleUploadCommand` dipakai catbox / gofile / pixeldrain
 *   (template 19 baris yang dulu identik di ketiga file).
 *
 * Rumah ideal jangka panjang untuk kedua factory ini adalah
 * utils/mirrorUtils.js — dipindah ke sana bila ada refactor berikutnya.
 */
const { getInputFile, uploadMany, formatMirrorResult, sizeHuman, PROVIDERS } = require('../utils/mirrorUtils');
const { ok, wait, fail, usage } = require('../utils/commandPretty');

const MIRROR_PROVIDERS = ['gofile', 'pixeldrain', 'catbox', 'tmpfiles'];

/**
 * Command mirror multi-provider (reupload / mirror).
 * @param {object} cfg
 * @param {string} cfg.name nama command
 * @param {string[]} cfg.aliases
 * @param {string} cfg.description
 * @param {string} cfg.title label di pesan loading/gagal (mis. 'Mirror')
 * @param {string} cfg.resultTitle judul hasil (mis. 'Mirror Result')
 * @param {string} cfg.loadingText teks loading pertama
 * @param {[string, string]} [cfg.usageText] bila ada, command tanpa argumen
 *   menampilkan usage ini (perilaku lama mirror) alih-alih lanjut ke
 *   getInputFile (perilaku lama reupload).
 */
function createMirrorCommand({ name, aliases, description, title, resultTitle, loadingText, usageText }) {
  return {
    name,
    aliases,
    autoDeleteInput: true,
    description,
    async execute(message, args = []) {
      if (usageText && !args.length) return message.channel.send(usage(usageText[0], usageText[1]));
      const loading = await message.channel.send(wait(title, loadingText)).catch(() => null);
      try {
        const file = await getInputFile(message, args);
        if (loading?.edit) await loading.edit(wait(title, `upload ${file.filename} (${sizeHuman(file.size)})...`)).catch(() => {});
        const results = await uploadMany(file, MIRROR_PROVIDERS);
        if (loading?.delete) await loading.delete().catch(() => {});
        return message.channel.send(formatMirrorResult(file, results, resultTitle));
      } catch (err) {
        if (loading?.edit) return loading.edit(fail(`${title} gagal`, err)).catch(() => {});
        return message.channel.send(fail(`${title} gagal`, err));
      }
    },
    // Shim run() dipertahankan di factory ini: suite test (upload-cluster)
    // menegaskan typeof mirror.run === 'function'. Nol pemanggil .run( di
    // production code, tapi kontrak test menguncinya — jangan hapus.
    async run(c, m, a) { return this.execute(m, a, c); },
  };
}

/**
 * Command upload satu provider (catbox / gofile / pixeldrain).
 * @param {object} cfg
 * @param {string} cfg.name nama command (= key di PROVIDERS)
 * @param {string[]} cfg.aliases
 * @param {string} cfg.description
 * @param {string} cfg.title label provider (mis. 'GoFile')
 */
function createSingleUploadCommand({ name, aliases, description, title }) {
  return {
    name,
    aliases,
    autoDeleteInput: true,
    description,
    async execute(message, args = []) {
      const loading = await message.channel.send(wait(`${title} Upload`, 'ambil file...')).catch(() => null);
      try {
        const file = await getInputFile(message, args);
        if (loading?.edit) await loading.edit(wait(`${title} Upload`, `upload ${file.filename} (${sizeHuman(file.size)})...`)).catch(() => {});
        const url = await PROVIDERS[name](file);
        if (loading?.delete) await loading.delete().catch(() => {});
        return message.channel.send(ok(`${title} Ready`, [['File', file.filename], ['Size', sizeHuman(file.size)], ['URL', url]]));
      } catch (err) {
        if (loading?.edit) return loading.edit(fail(`${title} gagal`, err)).catch(() => {});
        return message.channel.send(fail(`${title} gagal`, err));
      }
    },
  };
}

const reupload = createMirrorCommand({
  name: 'reupload',
  aliases: ['reup', 'remirror'],
  description: 'Reply attachment / URL lalu upload ke mirror S-tier',
  title: 'Reupload',
  resultTitle: 'Reupload Mirrors',
  loadingText: 'ambil file...',
});

module.exports = reupload;
module.exports.createMirrorCommand = createMirrorCommand;
module.exports.createSingleUploadCommand = createSingleUploadCommand;
