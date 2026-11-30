/**
 * dl.js — thin command (#17). Logika download tinggal di utils/workerJobUtils.js
 * (runDownloadJob). File ini hanya berisi nama/deskripsi/deteksi tipe.
 */
const { runDownloadJob } = require('../utils/workerJobUtils');

module.exports = {
    name: 'dl',
    description: 'Auto download audio/video dari URL (auto detect)',
    async execute(message, args) {
        const url = args[0];
        if (!url) return message.channel.send('```Usage: !dl <url>```');
        if (message.deletable) message.delete().catch(() => {});
        const isAudio = /youtu|soundcloud|spotify|music\.apple/i.test(url);
        await runDownloadJob(message, url, isAudio ? 'audio' : 'video');
    }
};
