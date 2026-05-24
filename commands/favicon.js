const { codeBlock, isUrl, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = { name:'favicon', description:'Cari favicon/icon website', async execute(message,args){
  const url=args[0]; if(!url||!isUrl(url)) return message.channel.send(codeBlock('Usage: !favicon <url>'));
  if(message.deletable) message.delete().catch(()=>{});
  await submitAndPoll(message,'FAVICON', w=>w.submitFavicon(url), async(r,msg,worker,id)=>{
    let out=`╭─[ FAVICON ]\nURL: ${r.finalUrl||r.url}\n\n`;
    for(const i of r.icons||[]) out+=`${i.rel} ${i.sizes||'-'}\n${i.href}\n\n`;
    await msg.edit(codeBlock(out+'╰────────')); try{await worker.deleteJob(id)}catch{};
  });
}};