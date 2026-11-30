const { runMediaCommand } = require('../utils/genericApis');
module.exports = { name:'facebook', aliases:['fb','fbdl','fbdown'], description:'Facebook video downloader', autoDeleteInput:true,
  async execute(message,args=[]){ return runMediaCommand({ message, args, title:'Facebook Downloader', usageText:'.fb <url Facebook>', example:'.fb https://facebook.com/...', urlRegex:/https?:\/\/.+(facebook\.com|fb\.watch)/i, baseName:'facebook', endpoints:[q=>`https://api.agatz.xyz/api/facebook?url=${q}`, q=>`https://api.ryzendesu.vip/api/downloader/fbdl?url=${q}`, q=>`https://api.vreden.my.id/api/facebook?url=${q}`] }); },
};
