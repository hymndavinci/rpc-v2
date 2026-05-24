const { codeBlock, isUrl, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = { name:'mime', description:'Cek MIME/content-type URL', async execute(message,args){
  const url=args[0]; if(!url||!isUrl(url)) return message.channel.send(codeBlock('Usage: !mime <url>'));
  if(message.deletable) message.delete().catch(()=>{});
  await submitAndPoll(message,'MIME', w=>w.submitMime(url), async(r,msg,worker,id)=>{ await msg.edit(codeBlock(`URL: ${r.url}\nStatus: ${r.status}\nType: ${r.contentType}\nSize: ${r.contentLength||'-'}\nModified: ${r.lastModified||'-'}\nETag: ${r.etag||'-'}`)); try{await worker.deleteJob(id)}catch{}; });
}};