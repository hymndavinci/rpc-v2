const { codeBlock, isUrl, clampJobOpts, sendFileOrLink, submitAndPoll } = require('../utils/workerJobUtils');

module.exports = {
  name: 'gif',
  description: 'GIF',
  async execute(message, args) {
    const url = args[0];
    if (!url || !isUrl(url)) {
      return message.channel.send(codeBlock('Usage: !gif <url> [start] [duration]'));
    }
    if (message.deletable) message.delete().catch(() => {});

    const rawStart = args[1] !== undefined ? Number(args[1]) : 0;
    const startTime = String(Number.isFinite(rawStart) ? Math.max(0, Math.min(86400, rawStart)) : 0);
    const rawDuration = args[2] !== undefined && Number.isFinite(Number(args[2])) ? Number(args[2]) : 5;
    const opts = clampJobOpts({ startTime, duration: rawDuration });

    await submitAndPoll(
      message,
      'GIF',
      (w) => w.submitGifmaker(url, opts),
      async (r, msg, worker, id) => {
        let uploaded = false;
        try {
          const res = await sendFileOrLink(msg, r, 'GIF');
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
