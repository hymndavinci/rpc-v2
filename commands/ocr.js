const { getImageFromMessage, uploadToTmpFiles, argsFrom } = require('../utils/ourinHttp');
const { getJson } = require('../utils/genericApis');
const { box, wait, fail } = require('../utils/commandPretty');
module.exports = { name:'ocr', aliases:['readimage','imgtext'], description:'OCR gambar dari URL/reply attachment', autoDeleteInput:true,
  async execute(message,args=[]){
    const input=argsFrom(args);
    const loading=await message.channel.send(wait('OCR','extract text...')).catch(()=>null);
    try{
      let url=input && /^https?:\/\//i.test(input) ? input : null;
      if(!url){ const buffer=await getImageFromMessage(message); url=await uploadToTmpFiles(buffer,'ocr-image.jpg','image/jpeg'); }
      const endpoints=[`https://api.ocr.space/parse/imageurl?apikey=helloworld&url=${encodeURIComponent(url)}`, `https://api.agatz.xyz/api/ocr?url=${encodeURIComponent(url)}`];
      let text='', provider='-'; let lastErr=null;
      for(const ep of endpoints){ try{ const d=await getJson(ep); text=d?.ParsedResults?.[0]?.ParsedText || d?.result || d?.text || d?.data?.text || ''; if(text){ provider=new URL(ep).hostname; break; } }catch(e){ lastErr=e; } }
      if(!text) throw lastErr || new Error('teks tidak ketemu');
      if(loading?.delete) await loading.delete().catch(()=>{});
      return message.channel.send(box('✅ OCR Result', [['Provider', provider], ['Chars', String(text.length)]], text.slice(0,1500)));
    }catch(err){ if(loading?.edit) return loading.edit(fail('OCR gagal',err)).catch(()=>{}); return message.channel.send(fail('OCR gagal',err)); }
  } };
