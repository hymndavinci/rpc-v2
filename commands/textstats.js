const { codeBlock, isUrl, submitAndPoll } = require('../utils/workerJobUtils');
module.exports = {
  name: 'textstats',
  description: 'Statistik teks / halaman web',
  async execute(message, args) {
    const input = args.join(' ');
    if (!input) return message.channel.send(codeBlock('Usage: !textstats <text | url>'));
    if (message.deletable) message.delete().catch(() => {});
    const payload = isUrl(input) ? { url: input } : { text: input };
    await submitAndPoll(message, 'TEXTSTATS',
      worker => worker.submitTextstats(payload),
      async (r, msg, worker, jobId) => {
        let out = `╭─[ TEXT STATS ]───────────────────\n\nChars        : ${r.chars}\nNo spaces    : ${r.charsNoSpaces}\nWords        : ${r.words}\nLines        : ${r.lines}\n\nTop words:\n`;
        out += (r.topWords || []).slice(0, 15).map(x => `${x.word}: ${x.count}`).join('\n') || '-';
        out += '\n\n╰──────────────────────────────────';
        await msg.edit(codeBlock(out));
        try { await worker.deleteJob(jobId); } catch {}
      });
  }
};
