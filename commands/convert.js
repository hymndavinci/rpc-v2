const { codeBlock, isUrl, sendFileOrLink, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = { name:'convert', description:'CONVERT', async execute(message,args){
  const url=args[0]; if(!url||!isUrl(url)) return message.channel.send(codeBlock('Usage: !convert <file_url> [format]'));
  if(message.deletable) message.delete().catch(()=>{});
  await submitAndPoll(message,'CONVERT', w=>w.submitConvert(url,{outputFormat:args[1]||'mp3'}), async(r,msg,worker,id)=>{ const res = await sendFileOrLink(msg,r,'CONVERTED FILE'); if(res && res.uploaded){ try{await worker.deleteJob(id)}catch{}; } }, 900000);
}};