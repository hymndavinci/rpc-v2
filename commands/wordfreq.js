const { codeBlock, isUrl, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = { name:'wordfreq', description:'Hitung frekuensi kata', async execute(message,args){
  const raw=args.join(' '); if(!raw) return message.channel.send(codeBlock('Usage: !wordfreq <text|url>'));
  const payload=isUrl(raw)?{url:raw,limit:30}:{text:raw,limit:30}; if(message.deletable) message.delete().catch(()=>{});
  await submitAndPoll(message,'WORDFREQ', w=>w.submitWordfreq(payload), async(r,msg,worker,id)=>{ let out=`Total: ${r.total}\n\n`; for(const x of r.top||[]) out+=`${x.word}: ${x.count}\n`; await msg.edit(codeBlock(out)); try{await worker.deleteJob(id)}catch{}; });
}};