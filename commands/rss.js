const { codeBlock, isUrl, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = { name:'rss', description:'Parse RSS/feed', async execute(message,args){
  const url=args[0]; if(!url||!isUrl(url)) return message.channel.send(codeBlock('Usage: !rss <url>'));
  if(message.deletable) message.delete().catch(()=>{});
  await submitAndPoll(message,'RSS', w=>w.submitRss(url), async(r,msg,worker,id)=>{
    let out=`╭─[ RSS ]\nTitle: ${r.title||'-'}\nCount: ${r.count}\n\n`;
    for(const item of r.items||[]) out+=`- ${item.title}\n  ${item.link}\n`;
    await msg.edit(codeBlock(out+'\n╰────────')); try{await worker.deleteJob(id)}catch{};
  });
}};