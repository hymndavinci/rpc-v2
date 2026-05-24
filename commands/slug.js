const { codeBlock, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = { name:'slug', description:'Slugify text', async execute(message,args){
  const text=args.join(' '); if(!text) return message.channel.send(codeBlock('Usage: !slug <text>'));
  if(message.deletable) message.delete().catch(()=>{});
  await submitAndPoll(message,'SLUGIFY', w=>w.submitSlugify(text), async(r,msg,worker,id)=>{ await msg.edit(codeBlock(r.slug||'')); try{await worker.deleteJob(id)}catch{}; });
}};