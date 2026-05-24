const { codeBlock, isUrl, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = { name:'og', description:'Ambil OpenGraph/meta tag', async execute(message,args){
  const url=args[0]; if(!url||!isUrl(url)) return message.channel.send(codeBlock('Usage: !og <url>'));
  if(message.deletable) message.delete().catch(()=>{});
  await submitAndPoll(message,'OG', w=>w.submitOg(url), async(r,msg,worker,id)=>{
    let out=`╭─[ OG META ]\nURL: ${r.finalUrl||r.url}\nTitle: ${r.title||'-'}\n\n`;
    for(const [k,v] of Object.entries(r.meta||{}).slice(0,25)) out+=`${k}: ${String(v).slice(0,180)}\n`;
    await msg.edit(codeBlock(out+'\n╰────────')); try{await worker.deleteJob(id)}catch{};
  });
}};