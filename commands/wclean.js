const { codeBlock } = require('../utils/workerJobUtils');
module.exports = { name:'wclean', description:'Cleanup old worker jobs', async execute(message){
  const w=require('../utils/workerClient');
  try{ const r=await w.cleanupJobs(); await message.channel.send(codeBlock('Cleanup OK\n'+JSON.stringify(r,null,2))); }
  catch(e){ await message.channel.send(codeBlock('Error: '+e.message)); }
}};