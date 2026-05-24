const { codeBlock, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = { name:'diff', description:'Diff text. Pisahkan pakai ||', async execute(message,args){
  const raw=args.join(' '); const parts=raw.split('||'); if(parts.length<2) return message.channel.send(codeBlock('Usage: !diff <text A> || <text B>'));
  if(message.deletable) message.delete().catch(()=>{});
  await submitAndPoll(message,'DIFF', w=>w.submitDiff(parts[0].trim(), parts.slice(1).join('||').trim()), async(r,msg,worker,id)=>{
    let out=`╭─[ DIFF ]\nLines A: ${r.linesA}\nLines B: ${r.linesB}\nChanged: ${r.changed}\n\n`;
    for(const c of r.changes||[]) out+=`#${c.line}\n- ${c.before}\n+ ${c.after}\n`;
    await msg.edit(codeBlock(out+'\n╰────────')); try{await worker.deleteJob(id)}catch{};
  });
}};