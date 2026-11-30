const axios = require('axios');
module.exports = { autoDeleteInput: true, name:'translate', aliases:['tr','tl'], description:'Translate text via Google endpoint', async execute(message,args=[]){
 let target='id'; let text=args.join(' ').trim(); const m=text.match(/^([a-z]{2})\s+([\s\S]+)/i); if(m){target=m[1].toLowerCase(); text=m[2].trim();}
 if(!text && message.reference?.messageId){ const ref=await message.channel.messages.fetch(message.reference.messageId).catch(()=>null); text=ref?.content||''; }
 if(!text) return message.reply('pakai: .tr [kode_bahasa] <teks>  contoh: .tr en aku lapar');
 try{ const {data}=await axios.get('https://translate.googleapis.com/translate_a/single',{timeout:20000,params:{client:'gtx',sl:'auto',tl:target,dt:'t',q:text}}); const out=(data?.[0]||[]).map(x=>x[0]).join(''); return message.channel.send('```txt\nTRANSLATE\n─────────\n'+`To: ${target}\n\n${out.slice(0,1800)}`+'\n```'); }
 catch(e){return message.reply('translate gagal: '+e.message);}
} };
