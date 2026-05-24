const { codeBlock } = require('../utils/workerJobUtils');
module.exports = { name:'worker', description:'Cek worker health', async execute(message){
  const w = require('../utils/workerClient');
  if(!w.isConfigured()) return message.channel.send(codeBlock('WORKER_URL/WORKER_SECRET belum diset'));
  try { const h = await w.getHealth(); await message.channel.send(codeBlock(JSON.stringify(h,null,2))); }
  catch(e){ await message.channel.send(codeBlock('Worker error: '+e.message)); }
}};