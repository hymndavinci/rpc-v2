const { codeBlock, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = { name:'time', description:'Timestamp converter', async execute(message,args){
  const value=args.join(' ');
  if(message.deletable) message.delete().catch(()=>{});
  await submitAndPoll(message,'TIMESTAMP', w=>w.submitTimestamp(value), async(r,msg,worker,id)=>{
    await msg.edit(codeBlock(`╭─[ TIME ]\nUnix : ${r.unix}\nMs   : ${r.ms}\nISO  : ${r.iso}\nUTC  : ${r.utc}\nLocal: ${r.local}\n╰────────`)); try{await worker.deleteJob(id)}catch{};
  });
}};