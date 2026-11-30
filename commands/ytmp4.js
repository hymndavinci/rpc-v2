const { tryApis } = require('../utils/genericApis');
const { sendRemoteFile, argsFrom } = require('../utils/ourinHttp');
const { ok, wait, fail, usage, cleanName } = require('../utils/commandPretty');
module.exports = { name:'ytmp4', aliases:['ytvideo','youtubemp4'], description:'Download video YouTube multi-provider', autoDeleteInput:true,
  async execute(message,args=[]){
    const input=argsFrom(args); if(!input) return message.channel.send(usage('.ytmp4 <url> [360/480/720]', '.ytmp4 https://youtu.be/... 720'));
    const [url,resRaw]=input.split(/\s+/); const resolusi=['360','480','720','1080'].includes(resRaw)?resRaw:'360';
    if(!/youtube\.com|youtu\.be/i.test(url)) return message.channel.send(fail('YouTube MP4','URL YouTube invalid'));
    const loading=await message.channel.send(wait('YouTube MP4',`ngambil video ${resolusi}p...`)).catch(()=>null);
    try{
      const q=encodeURIComponent(url);
      const result=await tryApis([`https://api.nexray.web.id/downloader/ytmp4?url=${q}&resolusi=${resolusi}`,`https://api.agatz.xyz/api/ytmp4?url=${q}`,`https://api.ryzendesu.vip/api/downloader/ytmp4?url=${q}`]);
      const video=result.urls.find(u=>/\.mp4|video|download/i.test(u) && !/\.mp3|audio|m4a/i.test(u)) || result.urls[0];
      if(!video) throw new Error('video URL kosong');
      const r=result.data?.result || result.data?.data || result.data || {};
      const title=r.title || 'youtube-video';
      if(loading?.delete) await loading.delete().catch(()=>{});
      return sendRemoteFile(message,video,`${cleanName(title)}.mp4`,ok('YouTube MP4 Ready', [['Title',title], ['Provider',result.provider], ['Quality',`${resolusi}p`]]));
    }catch(err){ if(loading?.edit) return loading.edit(fail('YouTube MP4 gagal',err)).catch(()=>{}); return message.channel.send(fail('YouTube MP4 gagal',err)); }
  } };
