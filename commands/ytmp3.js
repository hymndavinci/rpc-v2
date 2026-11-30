const { tryApis } = require('../utils/genericApis');
const { sendRemoteFile, argsFrom } = require('../utils/ourinHttp');
const { ok, wait, fail, usage, cleanName } = require('../utils/commandPretty');
module.exports = { name:'ytmp3', aliases:['ytaudio','youtubemp3'], description:'Download audio YouTube multi-provider', autoDeleteInput:true,
  async execute(message,args=[]){
    const url=argsFrom(args); if(!url) return message.channel.send(usage('.ytmp3 <url>', '.ytmp3 https://youtu.be/...'));
    if(!/youtube\.com|youtu\.be/i.test(url)) return message.channel.send(fail('YouTube MP3','URL YouTube invalid'));
    const loading=await message.channel.send(wait('YouTube MP3','ngambil audio...')).catch(()=>null);
    try{
      const q=encodeURIComponent(url);
      const result=await tryApis([`https://api.nexray.web.id/downloader/ytmp3?url=${q}`,`https://api.agatz.xyz/api/ytmp3?url=${q}`,`https://api.ryzendesu.vip/api/downloader/ytmp3?url=${q}`]);
      const audio=result.urls.find(u=>/\.mp3|audio|m4a|music/i.test(u)) || result.urls[0];
      if(!audio) throw new Error('audio URL kosong');
      const r=result.data?.result || result.data?.data || result.data || {};
      const title=r.title || 'youtube-audio';
      if(loading?.delete) await loading.delete().catch(()=>{});
      return sendRemoteFile(message,audio,`${cleanName(title)}.mp3`,ok('YouTube MP3 Ready', [['Title',title], ['Provider',result.provider], ['Format','MP3']]));
    }catch(err){ if(loading?.edit) return loading.edit(fail('YouTube MP3 gagal',err)).catch(()=>{}); return message.channel.send(fail('YouTube MP3 gagal',err)); }
  } };
