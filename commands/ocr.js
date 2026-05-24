const { codeBlock, isUrl, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = { name:'ocr', description:'OCR gambar URL', async execute(message,args){
  const url=args[0]; if(!url||!isUrl(url)) return message.channel.send(codeBlock('Usage: !ocr <image_url>'));
  if(message.deletable) message.delete().catch(()=>{});
  await submitAndPoll(message,'OCR', w=>w.submitOcr(url), async(r,msg,worker,id)=>{ await msg.edit(codeBlock(`Chars: ${r.charCount}\n\n${r.text||''}`)); try{await worker.deleteJob(id)}catch{}; }, 900000);
}};