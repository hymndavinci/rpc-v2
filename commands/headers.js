const { codeBlock, isUrl, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = { name:'headers', description:'Ambil HTTP headers', async execute(message,args){
  const url=args[0]; if(!url||!isUrl(url)) return message.channel.send(codeBlock('Usage: !headers <url>'));
  if(message.deletable) message.delete().catch(()=>{});
  await submitAndPoll(message,'HEADERS', w=>w.submitHeaders(url), async(r,msg,worker,id)=>{
    let out=`╭─[ HEADERS ]\nURL: ${r.url}\nStatus: ${r.status}\n\n`;
    for(const [k,v] of Object.entries(r.headers||{}).slice(0,30)) out+=`${k}: ${Array.isArray(v)?v.join(', '):v}\n`;
    await msg.edit(codeBlock(out+'\n╰────────')); try{await worker.deleteJob(id)}catch{};
  });
}};