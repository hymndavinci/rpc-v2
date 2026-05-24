const { codeBlock, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = {
  name: 'dns',
  description: 'DNS lookup domain',
  async execute(message, args) {
    const domain = args[0];
    if (!domain) return message.channel.send(codeBlock('Usage: !dns <domain> [A,MX,TXT,NS]'));
    const types = args[1] ? args[1].split(',').map(x => x.trim().toUpperCase()).filter(Boolean) : undefined;
    if (message.deletable) message.delete().catch(() => {});
    await submitAndPoll(message, 'DNS',
      worker => worker.submitDns(domain, types ? { types } : {}),
      async (r, msg, worker, jobId) => {
        let out = `╭─[ DNS ]──────────────────────────\n\nDomain: ${r.domain}\n\n`;
        for (const [type, rec] of Object.entries(r.records || {})) out += `${type}: ${JSON.stringify(rec)}\n`;
        out += '\n╰──────────────────────────────────';
        await msg.edit(codeBlock(out));
        try { await worker.deleteJob(jobId); } catch {}
      });
  }
};
