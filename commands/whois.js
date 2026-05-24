const { codeBlock, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = {
  name: 'whois',
  description: 'WHOIS lookup domain',
  async execute(message, args) {
    const target = args[0];
    if (!target) return message.channel.send(codeBlock('Usage: !whois <domain>'));
    if (message.deletable) message.delete().catch(() => {});
    await submitAndPoll(message, 'WHOIS',
      worker => worker.submitWhois(target),
      async (r, msg, worker, jobId) => {
        let out = `╭─[ WHOIS ]────────────────────────\n\nTarget    : ${r.target}\nRegistrar : ${r.registrar || '-'}\nCreated   : ${r.createdDate || '-'}\nExpiry    : ${r.expiryDate || '-'}\nUpdated   : ${r.updatedDate || '-'}\nStatus    : ${Array.isArray(r.status) ? r.status.join(', ') : (r.status || '-')}\nNS        : ${Array.isArray(r.nameServers) ? r.nameServers.slice(0,6).join(', ') : (r.nameServers || '-')}\n\n╰──────────────────────────────────`;
        await msg.edit(codeBlock(out));
        try { await worker.deleteJob(jobId); } catch {}
      });
  }
};
