/**
 * mp4.js — thin command (#17). Logika download tinggal di utils/workerJobUtils.js
 * (runDownloadJob). Format divalidasi terhadap allowlist di sana (#5).
 */
const { runDownloadJob } = require('../utils/workerJobUtils');

module.exports = {
    name: 'mp4',
    description: 'Download video dari URL',
    async execute(message, args) {
        const url = args[0];
        const fmt = args[1] || 'mp4';
        if (!url) return message.channel.send('```Usage: !mp4 <url> [mp4|webm|mkv]```');
        if (message.deletable) message.delete().catch(() => {});
        await runDownloadJob(message, url, 'video', { format: fmt });
    }
};
