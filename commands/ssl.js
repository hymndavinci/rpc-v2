const { codeBlock, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = { name:'ssl', description:'Cek SSL certificate domain', async execute(message,args){
  const domain=args[0]; if(!domain) return message.channel.send(codeBlock('Usage: !ssl <domain>'));
  if(message.deletable) message.delete().catch(()=>{});
  await submitAndPoll(message,'SSL', w=>w.submitSslcert(domain), async(r,msg,worker,id)=>{
    await msg.edit(codeBlock(`╭─[ SSL CERT ]\nDomain : ${r.domain}\nIssuer : ${JSON.stringify(r.issuer)}\nFrom   : ${r.validFrom}\nTo     : ${r.validTo}\nSHA256 : ${r.fingerprint256}\nSAN    : ${String(r.subjectAltName||'').slice(0,500)}\n╰────────`)); try{await worker.deleteJob(id)}catch{};
  });
}};