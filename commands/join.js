const { manager: streamBadgeManager } = require('../streaming/manager');
const voiceOwnership = require('../utils/voiceOwnership');

async function cleanupSameGuildConflicts(client, guildId) {
    const gid = String(guildId);
    const accNum = client.accountIndex || client._accountIndex || 1;

    try {
        const streamStatus = streamBadgeManager.getStatus(accNum, client);
        if (streamStatus && streamStatus.isRunning && String(streamStatus.guildId) === gid) {
            await streamBadgeManager.stop(accNum, { silent: true }).catch(() => {});
        }
    } catch {}

    try {
        const recService = require('./recService');
        const session = typeof recService.getSession === 'function' ? recService.getSession(client, gid) : null;
        if (session && typeof recService.stopRecordingDirect === 'function') {
            await recService.stopRecordingDirect(client, gid).catch(() => {});
        }
        if (typeof recService.stopPlaybackDirect === 'function') {
            recService.stopPlaybackDirect(client, gid);
        }
    } catch {}

    try {
        const { getVoiceConnection } = require('@discordjs/voice');
        if (typeof getVoiceConnection === 'function') {
            const group = client?.user?.id;
            const conn = (group ? getVoiceConnection(gid, group) : null) || getVoiceConnection(gid);
            if (conn && typeof conn.destroy === 'function') {
                conn.destroy();
            }
        }
    } catch {}

    if (client.ttsMap && typeof client.ttsMap.delete === 'function') {
        client.ttsMap.delete(gid);
    }
}

module.exports = {
    name: 'join',
    category: 'Music',
    description: 'Join a voice channel',
    async execute(message, args, client) {
        if (!message.guild) return message.reply('Command ini hanya bisa dipakai di server.');

        const guildId = message.guild.id;
        let channelId = args[0];

        // If no ID provided, try to get user's voice channel
        if (!channelId) {
            channelId = message.member?.voice?.channelId
                || message.guild.members?.cache?.get(message.author.id)?.voice?.channelId
                || message.guild.voiceStates?.cache?.get(message.author.id)?.channelId
                || null;
        }

        if (!channelId) {
            return message.reply('Please provide a channel ID or join a voice channel first!');
        }

        try {
            await cleanupSameGuildConflicts(client, guildId);

            if (client._muteState) delete client._muteState[guildId];
            if (client._deafState) delete client._deafState[guildId];

            voiceOwnership.claim(client, guildId, 'music', channelId);
            const sent = voiceOwnership.sendVoiceState(client, guildId, channelId, {
                selfMute: false,
                selfDeaf: false,
            });
            if (!sent) {
                voiceOwnership.release(client, guildId, 'music');
                return message.reply('Failed to join voice channel (no active gateway shard).');
            }
            message.reply(`Connected to <#${channelId}>`);
        } catch (error) {
            console.error(error);
            message.reply('Failed to join voice channel.');
        }
    }
};
