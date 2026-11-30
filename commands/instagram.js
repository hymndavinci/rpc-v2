const { runMediaCommand } = require('../utils/genericApis');
module.exports = { name:'instagram', aliases:['ig','igdl','insta'], description:'Instagram reel/post downloader', autoDeleteInput:true,
  async execute(message,args=[]){ return runMediaCommand({ message, args, title:'Instagram Downloader', usageText:'.ig <url Instagram>', example:'.ig https://www.instagram.com/reel/xxxxx', urlRegex:/https?:\/\/.+instagram\.com\/(p|reel|reels|stories|tv)\//i, baseName:'instagram', endpoints:[q=>`https://api.agatz.xyz/api/instagram?url=${q}`, q=>`https://api.ryzendesu.vip/api/downloader/igdl?url=${q}`, q=>`https://api.vreden.my.id/api/igdownload?url=${q}`] }); },
};
