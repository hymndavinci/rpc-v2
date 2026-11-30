/**
 * mp3.js — thin command (#17). Logika download tinggal di utils/workerJobUtils.js
 * (runDownloadJob). Format divalidasi terhadap allowlist di sana (#5).
 */
const { runDownloadJob } = require('../utils/workerJobUtils');

module.exports = {
    name: 'mp3',
    description: 'Download audio dari URL',
    async execute(message, args) {
        const url = args[0];
        const fmt = args[1] || 'mp3';
        if (!url) return message.channel.send('```Usage: !mp3 <url> [mp3|opus|m4a|wav]```');
        if (message.deletable) message.delete().catch(() => {});
        await runDownloadJob(message, url, 'audio', { audioFormat: fmt, audioQuality: '0' });
    }
};
