const axios = require('axios');
module.exports = { autoDeleteInput: true, name:'lyrics', aliases:['lyric','lirik'], description:'Search song lyrics via LRCLIB', async execute(message,args=[]){
 const q=args.join(' ').trim(); if(!q) return message.reply('pakai: .lyrics <judul lagu>');
 try{ const {data}=await axios.get('https://lrclib.net/api/search',{timeout:20000,params:{q},headers:{'User-Agent':'bunnyjellycat'}}); const item=(Array.isArray(data)?data:[]).find(x=>x.plainLyrics)||data?.[0]; if(!item) return message.reply('lyrics: no result'); const body=(item.plainLyrics||item.syncedLyrics||'').slice(0,1700); return message.channel.send('```txt\nLYRICS\n──────\n'+`${item.trackName||'-'} - ${item.artistName||'-'}\nAlbum: ${item.albumName||'-'}\n\n${body}${(item.plainLyrics||'').length>1700?'\n...':''}`+'\n```'); }
 catch(e){return message.reply('lyrics gagal: '+e.message);}
} };
