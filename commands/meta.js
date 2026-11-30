/**
 * meta.js — thin command (#17). Logika download tinggal di utils/workerJobUtils.js
 * (runDownloadJob).
 */
const { runDownloadJob } = require('../utils/workerJobUtils');

module.exports = {
    name: 'meta',
    description: 'Info video tanpa download',
    async execute(message, args) {
        const url = args[0];
        if (!url) return message.channel.send('```Usage: !meta <url>```');
        if (message.deletable) message.delete().catch(() => {});
        await runDownloadJob(message, url, 'metadata');
    }
};
