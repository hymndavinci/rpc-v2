const { codeBlock, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = { name:'color', description:'Parse warna hex/rgb', async execute(message,args){
  const color=args[0]; if(!color) return message.channel.send(codeBlock('Usage: !color <#hex|rgb>'));
  if(message.deletable) message.delete().catch(()=>{});
  await submitAndPoll(message,'COLOR', w=>w.submitColor(color), async(r,msg,worker,id)=>{
    await msg.edit(codeBlock(`╭─[ COLOR ]\nInput     : ${color}\nHex       : ${r.hex}\nRGB       : ${r.r}, ${r.g}, ${r.b}\nLighter   : ${r.lighter}\nDarker    : ${r.darker}\nContrast  : ${r.contrastText}\n╰────────`)); try{await worker.deleteJob(id)}catch{};
  });
}};