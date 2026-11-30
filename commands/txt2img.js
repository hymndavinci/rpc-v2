const { getJson, sendRemoteFile, argsFrom } = require('../utils/ourinHttp');
const { ok, wait, fail, usage } = require('../utils/commandPretty');
module.exports = { name:'txt2img', aliases:['imagine','t2i'], autoDeleteInput:true, description:'Generate gambar AI via neoxr. Butuh NEOXR_APIKEY env.',
  async execute(message,args=[]){
    const prompt=argsFrom(args); if(!prompt) return message.channel.send(usage('.txt2img <prompt>', '.txt2img brutalist discord dashboard'));
    const key=process.env.NEOXR_APIKEY; if(!key) return message.channel.send(fail('Text to Image','env NEOXR_APIKEY belum diisi'));
    const loading=await message.channel.send(wait('Text to Image','generate image...')).catch(()=>null);
    try{
      const data=await getJson(`https://api.neoxr.eu/api/stablediff?prompt=${encodeURIComponent(prompt)}&model=default&orientation=potrait&apikey=${key}`);
      const url=data?.data?.url || data?.url; if(!url) throw new Error('API tidak balikin image URL');
      if(loading?.delete) await loading.delete().catch(()=>{});
      return sendRemoteFile(message,url,'txt2img.png',ok('AI Image Ready', [['Prompt', prompt.slice(0,120)], ['Provider','neoxr']]));
    }catch(err){ if(loading?.edit) return loading.edit(fail('Text to Image gagal',err)).catch(()=>{}); return message.channel.send(fail('Text to Image gagal',err)); }
  } };
