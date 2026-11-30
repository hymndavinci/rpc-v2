const axios = require('axios');
const cheerio = require('cheerio');
const { sendRemoteFile, argsFrom } = require('../utils/ourinHttp');
const { UA } = require('../utils/genericApis');
const { ok, wait, fail, usage } = require('../utils/commandPretty');
module.exports = { name:'mediafire', aliases:['mf','mfdl','mediafiredl'], description:'MediaFire direct downloader', autoDeleteInput:true,
  async execute(message,args=[]){
    const url=argsFrom(args); if(!url) return message.channel.send(usage('.mf <url MediaFire>', '.mf https://www.mediafire.com/file/...'));
    if(!/https?:\/\/.+mediafire\.com\//i.test(url)) return message.channel.send(fail('MediaFire Downloader','URL MediaFire invalid'));
    const loading=await message.channel.send(wait('MediaFire Downloader','resolve direct link...')).catch(()=>null);
    try{
      const res=await axios.get(url,{timeout:Number(process.env.OURIN_TIMEOUT_MS||60000),headers:{'User-Agent':UA},validateStatus:()=>true});
      if(res.status<200||res.status>=300) throw new Error('HTTP '+res.status);
      const $=cheerio.load(res.data);
      const direct=$('a#downloadButton').attr('href') || $('a.input').attr('href') || $('a[href*="download"]').attr('href');
      const name=($('.filename').text() || $('div.dl-info div.filename').text() || direct?.split('/').pop() || 'mediafire-file.bin').trim();
      const size=($('.details li:contains("File size") span').text() || $('.filetype').text() || '-').trim();
      if(!direct) throw new Error('direct link tidak ketemu');
      if(loading?.delete) await loading.delete().catch(()=>{});
      return sendRemoteFile(message,direct,name,ok('MediaFire Ready', [['File',name], ['Size', size || '-']]));
    }catch(err){ if(loading?.edit) return loading.edit(fail('MediaFire gagal',err)).catch(()=>{}); return message.channel.send(fail('MediaFire gagal',err)); }
  } };
