const { codeBlock, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = { name:'urlcode', description:'URL encode/decode', async execute(message,args){
  const mode = (args[0] || '').toLowerCase() === 'decode' ? 'decode' : 'encode';
  const text = args.slice(1).join(' ');
  if (!text) return message.channel.send(codeBlock('Usage: !urlcode <encode|decode> <text>'));
  if (message.deletable) message.delete().catch(()=>{});
  await submitAndPoll(message,'URLCODE', w=>w.submitUrlcode(mode,text), async(r,msg,worker,id)=>{ await msg.edit(codeBlock(`╭─[ URLCODE ${r.mode||mode} ]\n\n${r.output||''}\n\n╰────────`)); try{await worker.deleteJob(id)}catch{}; });
}};