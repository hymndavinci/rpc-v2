const { runMediaCommand } = require('../utils/genericApis');
module.exports = { name:'threads', aliases:['threaddl','tdl'], description:'Threads media downloader', autoDeleteInput:true,
  async execute(message,args=[]){ return runMediaCommand({ message, args, title:'Threads Downloader', usageText:'.threads <url Threads>', example:'.threads https://www.threads.net/@user/post/xxxxx', urlRegex:/https?:\/\/.+threads\.(net|com)\//i, baseName:'threads', endpoints:[q=>`https://api.agatz.xyz/api/threads?url=${q}`, q=>`https://api.ryzendesu.vip/api/downloader/threads?url=${q}`, q=>`https://api.vreden.my.id/api/threads?url=${q}`] }); },
};
