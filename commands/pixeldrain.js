/**
 * pixeldrain.js — thin command (#32a). Template upload satu provider tinggal di
 * createSingleUploadCommand (commands/reupload.js).
 */
const { createSingleUploadCommand } = require('./reupload');

module.exports = createSingleUploadCommand({
  name: 'pixeldrain',
  aliases: ['pd', 'pix'],
  description: 'Upload file ke Pixeldrain',
  title: 'Pixeldrain',
});
