const { manager: streamBadgeManager } = require('../streaming/manager');
const voiceOwnership = require('../utils/voiceOwnership');

module.exports = {
    name: 'stop',
    description: 'Stop music and clear the queue',
    async execute(message, args, client) {
        if (!message.guild) {
            await message.channel.send('```This command only works in servers```');
            return;
        }

        if (!client.lavalink) {
            await message.channel.send('```Lavalink is not active```');
            return;
        }

        const guildId = message.guild.id;
        const gid = String(guildId);
        const queue = client.queueManager ? client.queueManager.get(gid) : null;
        const owner = voiceOwnership.getOwner(client, gid);
        const hasMusicVoice = owner === 'music' || (!owner && Boolean(client.lavalinkVoiceStates?.[gid]?.channelId));

        if (!queue && !hasMusicVoice) {
            await message.channel.send('```No music is playing```');
            return;
        }

        try {
            // Only stop same-guild Stream Badge if running in this guild
            try {
                const accNum = client.accountIndex || client._accountIndex || 1;
                const streamStatus = streamBadgeManager.getStatus(accNum, client);
                if (streamStatus && streamStatus.isRunning && String(streamStatus.guildId) === gid) {
                    await streamBadgeManager.stop(accNum, { silent: true }).catch(() => {});
                }
            } catch {}

            // Destroy Lavalink player
            if (client.lavalink) {
                await client.lavalink.destroyPlayer(gid).catch(() => {});
            }

            // Clear queue
            if (client.queueManager) {
                client.queueManager.delete(gid);
            }

            // Clear Music voice state and disconnect only if Music owns (or no other subsystem owns) this guild
            if (!owner || owner === 'music') {
                if (client.lavalinkVoiceStates) delete client.lavalinkVoiceStates[gid];
                if (client._muteState) delete client._muteState[gid];
                if (client._deafState) delete client._deafState[gid];
                voiceOwnership.sendVoiceState(client, gid, null, {
                    selfMute: false,
                    selfDeaf: false,
                });
                voiceOwnership.release(client, gid, 'music');
            }

            let response = '```\n';
            response += '╭─[ MUSIC STOPPED ]─╮\n\n';
            response += '  ⏹️ Player stopped\n';
            response += '  🗑️ Queue cleared\n';
            response += '  👋 Disconnected\n';
            response += '\n╰──────────────────────────────────╯\n```';

            await message.channel.send(response);

            if (message.deletable) {
                await message.delete().catch(() => { });
            }
        } catch (err) {
            console.error('[Stop Error]:', err);
            await message.channel.send(`\`\`\`js\n❌ Error: ${err.message}\n\`\`\``);
        }
    },
};
