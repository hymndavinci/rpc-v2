const axios = require('axios');
function fmt(n){return Number(n||0).toLocaleString('en-US')}
module.exports = { autoDeleteInput: true, name:'githubrepo', aliases:['ghrepo','repo'], description:'GitHub repository info', async execute(message,args=[]){
 const q=args.join(' ').trim().replace(/^https?:\/\/github\.com\//,'').replace(/\.git$/,'').replace(/^@/,'');
 if(!/^[\w.-]+\/[\w.-]+$/.test(q)) return message.reply('pakai: .repo owner/name');
 try{ const {data}=await axios.get(`https://api.github.com/repos/${q}`,{timeout:20000,headers:{'User-Agent':'bunnyjellycat'}}); return message.channel.send('```txt\nGITHUB REPO\n───────────\n'+[
`Name       : ${data.full_name}`,`Desc       : ${data.description||'-'}`,`Lang       : ${data.language||'-'}`,`Stars      : ${fmt(data.stargazers_count)}`,`Forks      : ${fmt(data.forks_count)}`,`Issues     : ${fmt(data.open_issues_count)}`,`License    : ${data.license?.spdx_id||'-'}`,`Updated    : ${data.updated_at}`,`URL        : ${data.html_url}`].join('\n')+'\n```'); }
 catch(e){return message.reply('repo gagal: '+(e.response?.status||e.message));}
} };
