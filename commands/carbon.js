const axios = require('axios');
module.exports = { autoDeleteInput: true, name:'carbon', aliases:['codeimg','carboncode'], description:'Generate carbon-style code image', async execute(message,args=[]){
 let code=args.join(' '); if(!code && message.reference?.messageId){ const ref=await message.channel.messages.fetch(message.reference.messageId).catch(()=>null); code=ref?.content||''; }
 if(!code) return message.reply('pakai: .carbon <kode> atau reply pesan kode');
 const wait=await message.reply('render carbon...').catch(()=>null);
 try{ const {data}=await axios.post('https://carbonara.solopov.dev/api/cook',{code,backgroundColor:'rgba(0,0,0,1)',theme:'seti',language:'auto'},{responseType:'arraybuffer',timeout:45000,headers:{'Content-Type':'application/json'}}); if(wait?.delete) wait.delete().catch(()=>{}); return message.channel.send({files:[{attachment:Buffer.from(data),name:'carbon.png'}]}); }
 catch(e){ if(wait?.delete) wait.delete().catch(()=>{}); return message.reply('carbon gagal: '+e.message); }
} };
