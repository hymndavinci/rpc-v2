const { codeBlock, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = { name:'uuid', description:'Generate UUID v4', async execute(message,args){
  const count = Math.min(50, Math.max(1, Number(args[0]) || 5));
  if (message.deletable) message.delete().catch(()=>{});
  await submitAndPoll(message,'UUID', w=>w.submitUuid({count}), async(r,msg,worker,id)=>{ await msg.edit(codeBlock('╭─[ UUID ]\n\n'+(r.uuids||[]).join('\n')+'\n\n╰────────')); try{await worker.deleteJob(id)}catch{}; });
}};