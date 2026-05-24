const { codeBlock, isUrl, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = { name:'robotscheck', description:'Cek robots allow/disallow path', async execute(message,args){
  const url=args[0]; const path=args[1]||'/'; if(!url||!isUrl(url)) return message.channel.send(codeBlock('Usage: !robotscheck <url> [path]'));
  if(message.deletable) message.delete().catch(()=>{});
  await submitAndPoll(message,'ROBOTSCHECK', w=>w.submitRobotscheck(url,{path}), async(r,msg,worker,id)=>{ await msg.edit(codeBlock(`Robots: ${r.robotsUrl}\nPath: ${r.path}\nAllowed: ${r.allowed?'yes':'no'}\nBlocked by: ${r.blockedBy||'-'}\nDisallow rules: ${r.disallowCount}`)); try{await worker.deleteJob(id)}catch{}; });
}};