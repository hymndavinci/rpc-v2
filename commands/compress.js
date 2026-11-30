const { codeBlock, isUrl, sendFileOrLink, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = { name:'compress', description:'COMPRESS', async execute(message,args){
  const url=args[0]; if(!url||!isUrl(url)) return message.channel.send(codeBlock('Usage: !compress <url> [crf] [maxHeight]'));
  if(message.deletable) message.delete().catch(()=>{});
  await submitAndPoll(message,'COMPRESS', w=>w.submitCompress(url,{crf:Number(args[1])||28,maxHeight:Number(args[2])||720}), async(r,msg,worker,id)=>{ const res = await sendFileOrLink(msg,r,'COMPRESSED VIDEO'); if(res && res.uploaded){ try{await worker.deleteJob(id)}catch{}; } }, 900000);
}};