const axios = require('axios');
module.exports = { autoDeleteInput: true, name:'tinyurl', aliases:['short','shorturl','shorten'], description:'Shorten URL', async execute(message,args=[]){
 const url=args.join(' ').trim(); if(!/^https?:\/\//i.test(url)) return message.reply('pakai: .short <url>');
 try{ const {data}=await axios.get('https://tinyurl.com/api-create.php',{timeout:15000,params:{url}}); return message.channel.send(String(data)); }
 catch(e){return message.reply('short gagal: '+e.message);}
} };
