const axios = require('axios');
module.exports = { autoDeleteInput: true, name:'wiki', aliases:['wikipedia','wik'], description:'Wikipedia summary search', async execute(message,args=[]){
 const q=args.join(' ').trim(); if(!q) return message.reply('pakai: .wiki <query>');
 try{ const search=await axios.get('https://id.wikipedia.org/w/rest.php/v1/search/page',{timeout:20000,params:{q,limit:1},headers:{'User-Agent':'bunnyjellycat'}}); const page=search.data?.pages?.[0]; if(!page) return message.reply('wiki: no result'); const title=page.title; const sum=await axios.get(`https://id.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`,{timeout:20000,headers:{'User-Agent':'bunnyjellycat'}}); const text=(sum.data.extract||page.excerpt||'-').replace(/<[^>]+>/g,''); return message.channel.send('```txt\nWIKIPEDIA\n─────────\n'+`Title : ${title}\nURL   : ${sum.data.content_urls?.desktop?.page||'https://id.wikipedia.org/wiki/'+encodeURIComponent(title)}\n\n${text.slice(0,1500)}`+'\n```'); }
 catch(e){return message.reply('wiki gagal: '+e.message);}
} };
