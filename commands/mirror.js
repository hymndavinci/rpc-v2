/**
 * mirror.js — alias perilaku reupload (#32a).
 *
 * reupload adalah superset strict dari mirror (provider sama persis,
 * getInputFile menerima URL juga), jadi mirror tidak lagi punya salinan
 * logikanya sendiri. File ini TETAP ADA agar pemakai lama `!mirror` /
 * `!mirr` tidak rusak — hanya label + usage check khas mirror yang
 * dipertahankan lewat factory di reupload.js.
 */
const { createMirrorCommand } = require('./reupload');

module.exports = createMirrorCommand({
  name: 'mirror',
  aliases: ['mirr'],
  description: 'Download URL lalu upload ke GoFile/Pixeldrain/Catbox/TmpFiles',
  title: 'Mirror',
  resultTitle: 'Mirror Result',
  loadingText: 'download file...',
  usageText: ['.mirror <url file>', '.mirror https://example.com/file.zip'],
});
