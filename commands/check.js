const { codeBlock, isUrl, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = {
  name: 'check',
  description: 'Cek website: status, response time, redirect, security headers',
  async execute(message, args) {
    const url = args[0];
    if (!url || !isUrl(url)) return message.channel.send(codeBlock('Usage: !check <url>'));
    if (message.deletable) message.delete().catch(() => {});
    await submitAndPoll(message, 'HTTPCHECK',
      worker => worker.submitHttpcheck(url),
      async (r, msg, worker, jobId) => {
        const sec = r.securityHeaders || {};
        let out = '╭─[ HTTP CHECK ]────────────────────\n\n';
        out += `URL       : ${r.url}\n`;
        out += `Final     : ${r.finalUrl || '-'}\n`;
        out += `Status    : ${r.status || '?'} ${r.statusText || ''}\n`;
        out += `OK        : ${r.ok ? 'yes' : 'no'}\n`;
        out += `Time      : ${r.responseMs || '?'} ms\n`;
        out += `Type      : ${r.contentType || '-'}\n`;
        out += `Title     : ${r.title || '-'}\n`;
        out += `Server    : ${r.server || '-'}\n`;
        out += `Security  : ${r.securityScore || '0/6'}\n`;
        out += `HSTS      : ${sec.hsts ? 'yes' : 'no'}\n`;
        out += `CSP       : ${sec.csp ? 'yes' : 'no'}\n`;
        out += `X-Frame   : ${sec.xFrameOptions ? 'yes' : 'no'}\n`;
        out += `Redirects : ${(r.redirects || []).length}\n`;
        out += '\n╰──────────────────────────────────';
        await msg.edit(codeBlock(out));
        try { await worker.deleteJob(jobId); } catch {}
      });
  }
};
