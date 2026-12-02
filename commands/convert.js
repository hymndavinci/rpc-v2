const { codeBlock, isUrl, validateMediaFormat, sendFileOrLink, submitAndPoll } = require('../utils/workerJobUtils');

module.exports = {
  name: 'convert',
  description: 'CONVERT',
  async execute(message, args) {
    const url = args[0];
    if (!url || !isUrl(url)) {
      return message.channel.send(codeBlock('Usage: !convert <file_url> [format]'));
    }

    const fmtCheck = validateMediaFormat('convert', args[1] || 'mp3');
    if (!fmtCheck.ok) {
      return message.channel.send(codeBlock(`❌ ${fmtCheck.error}`));
    }

    if (message.deletable) message.delete().catch(() => {});

    await submitAndPoll(
      message,
      'CONVERT',
      (w) => w.submitConvert(url, { outputFormat: fmtCheck.format }),
      async (r, msg, worker, id) => {
        let uploaded = false;
        try {
          const res = await sendFileOrLink(msg, r, 'CONVERTED FILE');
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
