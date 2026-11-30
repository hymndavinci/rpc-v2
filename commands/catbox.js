/**
 * catbox.js — thin command (#32a). Template upload satu provider tinggal di
 * createSingleUploadCommand (commands/reupload.js).
 */
const { createSingleUploadCommand } = require('./reupload');

module.exports = createSingleUploadCommand({
  name: 'catbox',
  aliases: ['catupload'],
  description: 'Upload file ke Catbox',
  title: 'Catbox',
});
