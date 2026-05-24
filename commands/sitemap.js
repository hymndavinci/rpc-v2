const { codeBlock, isUrl, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = { name:'sitemap', description:'Ambil sitemap.xml', async execute(message,args){
  const url=args[0]; if(!url||!isUrl(url)) return message.channel.send(codeBlock('Usage: !sitemap <url>'));
  if(message.deletable) message.delete().catch(()=>{});
  await submitAndPoll(message,'SITEMAP', w=>w.submitSitemap(url), async(r,msg,worker,id)=>{
    let out=`╭─[ SITEMAP ]\n${r.sitemapUrl}\nStatus: ${r.status}\nCount : ${r.count}\n\n`+(r.urls||[]).slice(0,30).join('\n');
    await msg.edit(codeBlock(out+'\n╰────────')); try{await worker.deleteJob(id)}catch{};
  });
}};