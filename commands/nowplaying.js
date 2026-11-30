function formatTime(ms) {
    const totalSeconds = Math.max(0, Math.floor(ms / 1000));
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

module.exports = {
    name: 'nowplaying',
    aliases: ['np'],
    category: 'Music',
    description: 'Show the currently playing track',
    execute(message, args, client) {
        if (!message.guild) {
            message.channel.send('```This command only works in servers```');
            return;
        }

        const queue = client.queueManager.get(message.guild.id);
        if (!queue || !queue.nowPlaying) {
            message.channel.send('```No music is playing```');
            return;
        }

        const info = queue.nowPlaying.info;
        const duration = info.length || 0;

        // Posisi aktual: dibekukan saat paused, berjalan dari lastUpdate saat play.
        let position = queue.position || 0;
        if (queue.lastUpdate && !queue.paused) {
            position += Date.now() - queue.lastUpdate;
            if (position > duration) position = duration;
        }

        const barLength = 20;
        const filled = duration > 0 ? Math.min(barLength, Math.floor((position / duration) * barLength)) : 0;
        const bar = '█'.repeat(filled) + '░'.repeat(Math.max(0, barLength - filled));

        let response = '```\n';
        response += '╭─[ NOW PLAYING ]─╮\n\n';
        response += `  ${queue.paused ? '⏸️ Paused' : '🎵 Playing'}:\n`;
        response += `  ${info.title}\n`;
        response += `  by ${info.author}\n\n`;
        response += `  [${bar}]\n`;
        response += `  ${formatTime(position)} / ${formatTime(duration)}\n\n`;
        response += `  🔊 Volume: ${queue.volume ?? 100}%   🔁 Loop: ${queue.loop || 'none'}\n`;
        response += `  📝 Queue: ${queue.songs.length} song(s)\n`;
        response += '\n╰──────────────────────────────────╯\n```';

        message.channel.send(response);

        if (message.deletable) {
            message.delete().catch(() => { });
        }
    },
};
