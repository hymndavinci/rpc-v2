const { codeBlock, downloadBuffer, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = {
  name: 'qr',
  description: 'Generate QR code',
  async execute(message, args) {
    const text = args.join(' ');
    if (!text) return message.channel.send(codeBlock('Usage: !qr <text/url>'));
    if (message.deletable) message.delete().catch(() => {});
    await submitAndPoll(message, 'QR',
      worker => worker.submitQr(text, { size: 1024 }),
      async (r, msg, worker, jobId) => {
        if (!r.fileUrl) return msg.edit(codeBlock('❌ Worker tidak mengembalikan file QR'));
        const buf = await downloadBuffer(r.fileUrl);
        await msg.edit(codeBlock('✅ QR generated'));
        await message.channel.send({ files: [{ attachment: buf, name: 'qr.png' }] });
        try { await msg.delete(); } catch {}
        try { await worker.deleteJob(jobId); } catch {}
      });
  }
};
