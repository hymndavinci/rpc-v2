const { runMediaCommand } = require('../utils/genericApis');
module.exports = { name:'capcut', aliases:['cc','ccdl','capcutdl'], description:'CapCut template/video downloader', autoDeleteInput:true,
  async execute(message,args=[]){ return runMediaCommand({ message, args, title:'CapCut Downloader', usageText:'.capcut <url CapCut>', example:'.capcut https://www.capcut.com/t/xxxxx', urlRegex:/https?:\/\/.+capcut\.com\//i, baseName:'capcut', endpoints:[q=>`https://api.agatz.xyz/api/capcut?url=${q}`, q=>`https://api.ryzendesu.vip/api/downloader/capcut?url=${q}`, q=>`https://api.vreden.my.id/api/capcut?url=${q}`] }); },
};
