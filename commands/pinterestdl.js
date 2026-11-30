const { runMediaCommand } = require('../utils/genericApis');
module.exports = { name:'pinterestdl', aliases:['pindl','pinvid','pdl'], description:'Pinterest image/video downloader', autoDeleteInput:true,
  async execute(message,args=[]){ return runMediaCommand({ message, args, title:'Pinterest Downloader', usageText:'.pindl <url Pinterest>', example:'.pindl https://pin.it/xxxxx', urlRegex:/https?:\/\/.+(pin\.it|pinterest\.)/i, baseName:'pinterest', endpoints:[q=>`https://api.agatz.xyz/api/pinterestdl?url=${q}`, q=>`https://api.ryzendesu.vip/api/downloader/pinterest?url=${q}`, q=>`https://api.vreden.my.id/api/pinterestdl?url=${q}`] }); },
};
