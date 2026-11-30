module.exports = {
    name: 'pause',
    category: 'Music',
    description: 'Pause the current track (queue is kept)',
    async execute(message, args, client) {
        if (!message.guild) {
            await message.channel.send('```This command only works in servers```');
            return;
        }

        if (!client.lavalink) {
            await message.channel.send('```Lavalink is not active```');
            return;
        }

        const queue = client.queueManager ? client.queueManager.get(message.guild.id) : null;

        if (!queue || !queue.nowPlaying) {
            await message.channel.send('```No music is playing```');
            return;
        }

        if (queue.paused) {
            await message.channel.send('```Already paused```');
            return;
        }

        try {
            await client.lavalink.updatePlayerProperties(message.guild.id, { paused: true });

            // Bekukan posisi agar !nowplaying / dashboard tidak terus jalan.
            if (queue.lastUpdate) {
                queue.position = Math.min(
                    (queue.position || 0) + (Date.now() - queue.lastUpdate),
                    queue.nowPlaying.info.length
                );
            }
            queue.lastUpdate = Date.now();
            queue.paused = true;

            let response = '```\n';
            response += '╭─[ PAUSED ]─╮\n\n';
            response += `  ⏸️ ${queue.nowPlaying.info.title}\n`;
            response += `     by ${queue.nowPlaying.info.author}\n`;
            response += `  📝 ${queue.songs.length} song(s) still in queue\n`;
            response += '\n╰──────────────────────────────────╯\n```';

            await message.channel.send(response);

            if (message.deletable) {
                await message.delete().catch(() => { });
            }
        } catch (err) {
            console.error('[Pause Error]:', err);
            await message.channel.send(`\`\`\`js\n❌ Error: ${err.message}\n\`\`\``);
        }
    },
};
