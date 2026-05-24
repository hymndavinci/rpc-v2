const { codeBlock, isUrl, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = { name:'minify', description:'Minify js/css/html/text dari text atau URL', async execute(message,args){
  const kind=args[0]||'text'; const rest=args.slice(1).join(' '); if(!rest) return message.channel.send(codeBlock('Usage: !minify <js|css|html|text> <text|url>'));
  const payload=isUrl(rest)?{kind,url:rest}:{kind,text:rest};
  if(message.deletable) message.delete().catch(()=>{});
  await submitAndPoll(message,'MINIFY', w=>w.submitMinify(payload), async(r,msg,worker,id)=>{ await msg.edit(codeBlock(`Before: ${r.before}\nAfter : ${r.after}\nSaved : ${r.saved}\n\n${r.output||''}`)); try{await worker.deleteJob(id)}catch{}; });
}};