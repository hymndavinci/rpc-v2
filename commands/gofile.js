/**
 * gofile.js — thin command (#32a). Template upload satu provider tinggal di
 * createSingleUploadCommand (commands/reupload.js).
 */
const { createSingleUploadCommand } = require('./reupload');

module.exports = createSingleUploadCommand({
  name: 'gofile',
  aliases: ['goupload'],
  description: 'Upload file ke GoFile',
  title: 'GoFile',
});
