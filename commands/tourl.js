const { getBuffer } = require('../utils/ourinHttp');
const { uploadMany, formatMirrorResult, safeName } = require('../utils/mirrorUtils');
const { wait, fail, usage } = require('../utils/commandPretty');
module.exports = { name:'tourl', aliases:['upload','imgurl'], description:'Upload attachment ke mirror URL', autoDeleteInput:true,
  async execute(message, _args = []){
    let att=message.attachments?.first?.();
    if(!att && message.reference?.messageId){ const ref=await message.channel.messages.fetch(message.reference.messageId).catch(()=>null); att=ref?.attachments?.first?.(); }
    if(!att?.url) return message.channel.send(usage('.tourl', 'reply/kirim file lalu .tourl'));
    const loading=await message.channel.send(wait('To URL','upload ke mirror...')).catch(()=>null);
    try{
      const buffer=await getBuffer(att.url);
      const file={ buffer, filename:safeName(att.name || 'attachment.bin'), contentType:att.contentType || 'application/octet-stream', size:buffer.length };
      const providers=/^image\//i.test(file.contentType) ? ['catbox','tmpfiles','telegraph'] : ['catbox','tmpfiles','gofile','pixeldrain'];
      const results=await uploadMany(file, providers);
      if(loading?.delete) await loading.delete().catch(()=>{});
      return message.channel.send(formatMirrorResult(file, results, 'Upload URL Ready'));
    }catch(err){ if(loading?.edit) return loading.edit(fail('To URL gagal',err)).catch(()=>{}); return message.channel.send(fail('To URL gagal',err)); }
  } };
