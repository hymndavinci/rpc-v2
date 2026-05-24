const { codeBlock, isUrl, sendFileOrLink, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = { name:'thumb', description:'THUMBNAIL', async execute(message,args){
  const url=args[0]; if(!url||!isUrl(url)) return message.channel.send(codeBlock('Usage: !thumb <url>'));
  if(message.deletable) message.delete().catch(()=>{});
  await submitAndPoll(message,'THUMBNAIL', w=>w.submitThumbnail(url), async(r,msg,worker,id)=>{ await sendFileOrLink(msg,r,'THUMBNAIL'); try{await worker.deleteJob(id)}catch{}; }, 900000);
}};