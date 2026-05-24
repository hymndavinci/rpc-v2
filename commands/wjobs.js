const { codeBlock } = require('../utils/workerJobUtils');
module.exports = { name:'wjobs', description:'List worker jobs', async execute(message,args){
  const w=require('../utils/workerClient'); const limit=Number(args[0])||10;
  try{ const data=await w.listJobs({limit}); const list=data.jobs||[]; let out='╭─[ WORKER JOBS ]\n\n'; for(const j of list) out+=`${j.id} | ${j.type} | ${j.status}\n`; await message.channel.send(codeBlock(out+'\n╰────────')); }
  catch(e){ await message.channel.send(codeBlock('Error: '+e.message)); }
}};