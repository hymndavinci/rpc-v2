const { codeBlock, isUrl, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = { name:'emails', description:'Extract email dari text atau URL', async execute(message,args){
  const raw=args.join(' '); if(!raw) return message.channel.send(codeBlock('Usage: !emails <text|url>'));
  const payload=isUrl(raw)?{url:raw}:{text:raw}; if(message.deletable) message.delete().catch(()=>{});
  await submitAndPoll(message,'EMAILS', w=>w.submitEmails(payload), async(r,msg,worker,id)=>{ await msg.edit(codeBlock(`Found: ${r.count}\n\n`+(r.emails||[]).join('\n'))); try{await worker.deleteJob(id)}catch{}; });
}};