const { codeBlock, isUrl, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = {
  name: 'hash',
  description: 'Generate MD5/SHA1/SHA256 dari text atau URL file',
  async execute(message, args) {
    const input = args.join(' ');
    if (!input) return message.channel.send(codeBlock('Usage: !hash <text | url>'));
    if (message.deletable) message.delete().catch(() => {});
    const payload = isUrl(input) ? { url: input } : { text: input };
    await submitAndPoll(message, 'HASH',
      worker => worker.submitHash(payload),
      async (r, msg, worker, jobId) => {
        let out = `╭─[ HASH ]─────────────────────────\n\nSource : ${r.source}\nBytes  : ${r.bytes}\n\nMD5    : ${r.md5}\nSHA1   : ${r.sha1}\nSHA256 : ${r.sha256}\n\n╰──────────────────────────────────`;
        await msg.edit(codeBlock(out));
        try { await worker.deleteJob(jobId); } catch {}
      });
  }
};
