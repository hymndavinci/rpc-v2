const { codeBlock, isUrl, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = { name:'playlist', description:'Download playlist terbatas, return links', async execute(message,args){
  const url=args[0]; const limit=Math.min(25, Number(args[1])||5); if(!url||!isUrl(url)) return message.channel.send(codeBlock('Usage: !playlist <url> [limit]'));
  if(message.deletable) message.delete().catch(()=>{});
  await submitAndPoll(message,'PLAYLIST', w=>w.submitYtplaylist(url,{limit}), async(r,msg,worker,id)=>{ let out=`Count: ${r.count}\nTotal: ${r.totalMb} MB\n\n`; for(const f of r.files||[]) out+=`${f.fileName} (${f.sizeMb} MB)\n${f.fileUrl}\n`; await msg.edit(codeBlock(out)); try{await worker.deleteJob(id)}catch{}; }, 1200000);
}};