module.exports = {
    name: 'ping',
    description: 'Check bot latency',
    async execute(message, args, client) {
        try {
            const sent = await message.reply('Pinging...');
            const latency = sent.createdTimestamp - message.createdTimestamp;
            const apiLatency = Math.round(client.ws.ping);

            await sent.edit(`🏓 Pong!\nLatency: ${latency}ms\nAPI Latency: ${apiLatency}ms`).catch(() => {});
        } catch (e) {
            console.error('Ping command error:', e);
        }
    }
};
