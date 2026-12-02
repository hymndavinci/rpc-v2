const { codeBlock, isUrl, clampJobOpts, sendFileOrLink, submitAndPoll } = require('../utils/workerJobUtils');

module.exports = {
  name: 'compress',
  description: 'COMPRESS',
  async execute(message, args) {
    const url = args[0];
    if (!url || !isUrl(url)) {
      return message.channel.send(codeBlock('Usage: !compress <url> [crf] [maxHeight]'));
    }
    if (message.deletable) message.delete().catch(() => {});

    const rawCrf = args[1] !== undefined && Number.isFinite(Number(args[1])) ? Number(args[1]) : 28;
    const rawMaxHeight = args[2] !== undefined && Number.isFinite(Number(args[2])) ? Number(args[2]) : 720;
    const opts = clampJobOpts({ crf: rawCrf, maxHeight: rawMaxHeight });

    await submitAndPoll(
      message,
      'COMPRESS',
      (w) => w.submitCompress(url, opts),
      async (r, msg, worker, id) => {
        let uploaded = false;
        try {
          const res = await sendFileOrLink(msg, r, 'COMPRESSED VIDEO');
          uploaded = Boolean(res && res.uploaded);
        } finally {
          if (uploaded) {
            try { await worker.deleteJob(id); } catch {}
          }
        }
      },
      900000
    );
  },
};
