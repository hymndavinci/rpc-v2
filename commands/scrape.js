/**
 * scrape.js — thin command (#17). Logika download tinggal di utils/workerJobUtils.js
 * (runDownloadJob).
 */
const { runDownloadJob } = require('../utils/workerJobUtils');

module.exports = {
    name: 'scrape',
    description: 'Scrape teks dari halaman web',
    async execute(message, args) {
        const url = args[0];
        const selector = args[1] || null;
        if (!url) return message.channel.send('```Usage: !scrape <url> [css-selector]```');
        if (message.deletable) message.delete().catch(() => {});
        await runDownloadJob(message, url, 'scrape', selector ? { selector } : {});
    }
};
