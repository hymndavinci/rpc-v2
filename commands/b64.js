const { codeBlock, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = { name:'b64', description:'Base64 encode/decode', async execute(message,args){
  const mode = (args[0] || '').toLowerCase() === 'decode' ? 'decode' : 'encode';
  const text = args.slice(1).join(' ');
  if (!text) return message.channel.send(codeBlock('Usage: !b64 <encode|decode> <text>'));
  if (message.deletable) message.delete().catch(()=>{});
  await submitAndPoll(message,'BASE64', w=>w.submitBase64(mode,text), async(r,msg,worker,id)=>{ await msg.edit(codeBlock(`╭─[ BASE64 ${r.mode||mode} ]\n\n${r.output||''}\n\n╰────────`)); try{await worker.deleteJob(id)}catch{}; });
}};