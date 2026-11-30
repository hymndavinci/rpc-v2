module.exports = { autoDeleteInput: true, name:'httpcat', aliases:['catstatus','statuscat'], description:'HTTP status cat image', async execute(message,args=[]){
 const code=String(args[0]||'404').replace(/\D/g,''); if(!code) return message.reply('pakai: .httpcat 404');
 return message.channel.send({content:`HTTP ${code}`,files:[{attachment:`https://http.cat/${code}.jpg`,name:`http-${code}.jpg`}]});
} };
