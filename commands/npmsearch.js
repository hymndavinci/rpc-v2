const axios = require('axios');
module.exports = { autoDeleteInput: true, name:'npmsearch', aliases:['npmjs','npms'], description:'Search npm package', async execute(message,args=[]){
 const q=args.join(' ').trim(); if(!q) return message.reply('pakai: .npms <package/query>');
 try{ const {data}=await axios.get('https://registry.npmjs.org/-/v1/search',{timeout:20000,params:{text:q,size:5}}); const rows=(data.objects||[]).map((x,i)=>`${i+1}. ${x.package.name}@${x.package.version}\n   ${x.package.description||'-'}\n   ${x.package.links?.npm||''}`); return message.channel.send('```txt\nNPM SEARCH\n──────────\n'+(rows.join('\n\n')||'no result')+'\n```'); }
 catch(e){return message.reply('npmsearch gagal: '+e.message);}
} };
