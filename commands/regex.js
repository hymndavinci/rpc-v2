const { codeBlock, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = { name:'regex', description:'Regex tester', async execute(message,args){
  const pattern = args[0]; const flags = args[1] || 'gi'; const text = args.slice(2).join(' ');
  if (!pattern || !text) return message.channel.send(codeBlock('Usage: !regex <pattern> <flags> <text>'));
  if (message.deletable) message.delete().catch(()=>{});
  await submitAndPoll(message,'REGEX', w=>w.submitRegex(pattern,flags,text), async(r,msg,worker,id)=>{
    let out=`╭─[ REGEX ]\nPattern : ${r.pattern}\nFlags   : ${r.flags}\nCount   : ${r.count}\n\n`;
    for (const m of (r.matches||[]).slice(0,20)) out += `[${m.index}] ${m.match}\n`;
    await msg.edit(codeBlock(out+'\n╰────────')); try{await worker.deleteJob(id)}catch{};
  });
}};