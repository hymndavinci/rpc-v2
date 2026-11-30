module.exports = {
    name: 'autoplay',
    category: 'Music',
    description: 'Toggle Autoplay on/off',
    async execute(message, args, client) {
        if (!message.guild) return message.reply('Command ini hanya bisa dipakai di server.');
        if (!client.queueManager) return;
        const guildId = message.guild.id;
        const queue = client.queueManager.get(guildId);

        if (!queue) {
            return message.reply('bruh no music is currently playing.');
        }

        queue.autoplay = !queue.autoplay;

        if (queue.autoplay) {
            await client.queueManager.fillAutoplayQueue(client, guildId);
            await message.reply('Autoplay is now **ENABLED**.').catch(() => {});
        } else {
            await message.reply('Autoplay is now **DISABLED**.').catch(() => {});
        }
    }
};
