const { codeBlock, isUrl, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = { name:'imginfo', description:'Info gambar dari URL', async execute(message,args){
  const url=args[0]; if(!url||!isUrl(url)) return message.channel.send(codeBlock('Usage: !imginfo <image_url>'));
  if(message.deletable) message.delete().catch(()=>{});
  await submitAndPoll(message,'IMGINFO', w=>w.submitImginfo(url), async(r,msg,worker,id)=>{ await msg.edit(codeBlock(`URL: ${r.url}\nType: ${r.contentType}\nFormat: ${r.format}\nSize: ${r.sizeMb} MB\nWidth: ${r.width}\nHeight: ${r.height}\nAlpha: ${r.hasAlpha}\nPages: ${r.pages||'-'}`)); try{await worker.deleteJob(id)}catch{}; });
}};