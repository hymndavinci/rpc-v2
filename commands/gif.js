const { codeBlock, isUrl, sendFileOrLink, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = { name:'gif', description:'GIF', async execute(message,args){
  const url=args[0]; if(!url||!isUrl(url)) return message.channel.send(codeBlock('Usage: !gif <url> [start] [duration]'));
  if(message.deletable) message.delete().catch(()=>{});
  await submitAndPoll(message,'GIF', w=>w.submitGifmaker(url,{startTime:args[1]||'0',duration:Number(args[2])||5}), async(r,msg,worker,id)=>{ const res = await sendFileOrLink(msg,r,'GIF'); if(res && res.uploaded){ try{await worker.deleteJob(id)}catch{}; } }, 900000);
}};