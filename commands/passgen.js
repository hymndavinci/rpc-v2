const { codeBlock, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = { name:'passgen', description:'Generate password kuat', async execute(message,args){
  const length=Number(args[0])||24, count=Number(args[1])||5;
  if(message.deletable) message.delete().catch(()=>{});
  await submitAndPoll(message,'PASSGEN', w=>w.submitPassword({length,count}), async(r,msg,worker,id)=>{ await msg.edit(codeBlock('╭─[ PASSWORDS ]\n\n'+(r.passwords||[]).join('\n')+'\n\n╰────────')); try{await worker.deleteJob(id)}catch{}; });
}};