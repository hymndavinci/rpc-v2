const { codeBlock, isUrl, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = {
  name: 'links',
  description: 'Extract link dari website',
  async execute(message, args) {
    const url = args[0];
    const limit = Number(args[1] || 30);
    if (!url || !isUrl(url)) return message.channel.send(codeBlock('Usage: !links <url> [limit]'));
    if (message.deletable) message.delete().catch(() => {});
    await submitAndPoll(message, 'LINKS',
      worker => worker.submitExtractlinks(url, { limit }),
      async (r, msg, worker, jobId) => {
        let out = `╭─[ LINKS ]────────────────────────\n\nURL      : ${r.url}\nTotal    : ${r.count}\nInternal : ${r.internal}\nExternal : ${r.external}\n\n`;
        for (const l of (r.links || []).slice(0, 25)) out += `${l.internal ? 'IN ' : 'OUT'} ${l.text || '-'}\n${l.href}\n\n`;
        out += '╰──────────────────────────────────';
        await msg.edit(codeBlock(out));
        try { await worker.deleteJob(jobId); } catch {}
      });
  }
};
