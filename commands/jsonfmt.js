const { codeBlock, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = { name:'jsonfmt', description:'Format/minify JSON', async execute(message,args){
  const minify = args[0] === 'min';
  const text = (minify ? args.slice(1) : args).join(' ');
  if (!text) return message.channel.send(codeBlock('Usage: !jsonfmt [min] <json>'));
  if (message.deletable) message.delete().catch(()=>{});
  await submitAndPoll(message,'JSONFMT', w=>w.submitJsonfmt(text,{minify}), async(r,msg,worker,id)=>{ await msg.edit(codeBlock(r.output || '')); try{await worker.deleteJob(id)}catch{}; });
}};