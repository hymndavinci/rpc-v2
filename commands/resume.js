module.exports = {
    name: 'resume',
    category: 'Music',
    description: 'Resume the paused track',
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

        if (!queue.paused) {
            await message.channel.send('```Already playing```');
            return;
        }

        try {
            await client.lavalink.updatePlayerProperties(message.guild.id, { paused: false });

            queue.lastUpdate = Date.now();
            queue.paused = false;

            let response = '```\n';
            response += '╭─[ RESUMED ]─╮\n\n';
            response += `  ▶️ ${queue.nowPlaying.info.title}\n`;
            response += `     by ${queue.nowPlaying.info.author}\n`;
            response += '\n╰──────────────────────────────────╯\n```';

            await message.channel.send(response);

            if (message.deletable) {
                await message.delete().catch(() => { });
            }
        } catch (err) {
            console.error('[Resume Error]:', err);
            await message.channel.send(`\`\`\`js\n❌ Error: ${err.message}\n\`\`\``);
        }
    },
};
