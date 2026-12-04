const axios = require('axios');
function fmt(n){return Number(n||0).toLocaleString('en-US')}
module.exports = { autoDeleteInput: true, name:'githubuser', aliases:['ghuser','ghstalk'], description:'GitHub user info', async execute(message,args=[]){
 const user=args.join(' ').trim().replace(/^@/,'').replace(/^https?:\/\/github\.com\//,'').split('/')[0]; if(!user) return message.reply('pakai: .ghuser <username>');
 try{ const {data}=await axios.get(`https://api.github.com/users/${encodeURIComponent(user)}`,{timeout:20000,headers:{'User-Agent':'bunnyjellycat'}}); return message.channel.send({content:'```txt\nGITHUB USER\n───────────\n'+[
`User       : ${data.login}`,`Name       : ${data.name||'-'}`,`Bio        : ${data.bio||'-'}`,`Company    : ${data.company||'-'}`,`Location   : ${data.location||'-'}`,`Repos      : ${fmt(data.public_repos)}`,`Followers  : ${fmt(data.followers)}`,`Following  : ${fmt(data.following)}`,`Created    : ${data.created_at}`,`URL        : ${data.html_url}`].join('\n')+'\n```', files: data.avatar_url ? [{attachment:data.avatar_url,name:'avatar.png'}] : []}); }
 catch(e){return message.reply('ghuser gagal: '+(e.response?.status||e.message));}
} };
