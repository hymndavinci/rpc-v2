const { codeBlock, isUrl, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = { name:'redirects', description:'Cek redirect chain', async execute(message,args){
  const url=args[0]; if(!url||!isUrl(url)) return message.channel.send(codeBlock('Usage: !redirects <url>'));
  if(message.deletable) message.delete().catch(()=>{});
  await submitAndPoll(message,'REDIRECTS', w=>w.submitRedirects(url), async(r,msg,worker,id)=>{
    let out=`╭─[ REDIRECTS ]\nStart: ${r.start}\nFinal: ${r.final}\nHops : ${r.hops}\n\n`;
    for(const c of r.chain||[]) out+=`${c.status} ${c.url}${c.location?' -> '+c.location:''}\n`;
    await msg.edit(codeBlock(out+'\n╰────────')); try{await worker.deleteJob(id)}catch{};
  });
}};