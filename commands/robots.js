const { codeBlock, isUrl, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = {
  name: 'robots',
  description: 'Cek robots.txt dan sitemap website',
  async execute(message, args) {
    const url = args[0];
    if (!url || !isUrl(url)) return message.channel.send(codeBlock('Usage: !robots <url>'));
    if (message.deletable) message.delete().catch(() => {});
    await submitAndPoll(message, 'ROBOTS',
      worker => worker.submitRobots(url),
      async (r, msg, worker, jobId) => {
        let out = `╭─[ ROBOTS ]───────────────────────\n\nFound    : ${r.found ? 'yes' : 'no'}\nURL      : ${r.robotsUrl || '-'}\nStatus   : ${r.status || '-'}\nSitemaps : ${(r.sitemaps || []).join(', ') || '-'}\nDisallow : ${r.disallowCount || 0}\n\n`;
        if (r.disallow && r.disallow.length) out += r.disallow.slice(0, 25).map(x => `- ${x}`).join('\n');
        if (r.error) out += `Error: ${r.error}\n`;
        out += '\n╰──────────────────────────────────';
        await msg.edit(codeBlock(out));
        try { await worker.deleteJob(jobId); } catch {}
      });
  }
};
