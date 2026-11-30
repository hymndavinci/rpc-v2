const { manager: streamBadgeManager } = require('../streaming/manager');
const voiceOwnership = require('../utils/voiceOwnership');

module.exports = {
    name: 'left',
    category: 'Music',
    description: 'Leave the voice channel and stop music',
    async execute(message, args, client) {
        if (!message.guild) return message.reply('Command ini hanya bisa dipakai di server.');

        const guildId = message.guild.id;
        const gid = String(guildId);
        const accNum = client.accountIndex || client._accountIndex || 1;

        let botOwnedVoice = Boolean(voiceOwnership.getOwner(client, gid));

        // Stop same-guild Stream Badge only
        try {
            const streamStatus = streamBadgeManager.getStatus(accNum, client);
            if (streamStatus && streamStatus.isRunning && String(streamStatus.guildId) === gid) {
                botOwnedVoice = true;
                await streamBadgeManager.stop(accNum, { silent: true }).catch(() => {});
            }
        } catch {}

        // Stop same-guild Recorder / @discordjs/voice connection only
        try {
            const recService = require('./recService');
            const session = typeof recService.getSession === 'function' ? recService.getSession(client, gid) : null;
            if (session) {
                botOwnedVoice = true;
                if (typeof recService.stopRecordingDirect === 'function') {
                    await recService.stopRecordingDirect(client, gid).catch(() => {});
                }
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
                    botOwnedVoice = true;
                    conn.destroy();
                }
            }
        } catch {}

        // Clear same-guild TTS
        if (client.ttsMap && typeof client.ttsMap.delete === 'function') {
            if (client.ttsMap.has?.(gid)) botOwnedVoice = true;
            client.ttsMap.delete(gid);
        }

        // Stop music and clear queue
        const queue = client.queueManager ? client.queueManager.get(gid) : null;
        if (queue) {
            botOwnedVoice = true;
            client.queueManager.delete(gid);
        }

        if (client.lavalinkVoiceStates && client.lavalinkVoiceStates[gid]) {
            botOwnedVoice = true;
            delete client.lavalinkVoiceStates[gid];
        }
        if (client._muteState) delete client._muteState[gid];
        if (client._deafState) delete client._deafState[gid];

        if (client.lavalink) {
            try {
                await client.lavalink.destroyPlayer(gid);
            } catch (e) { }
        }

        // Only send OP 4 disconnect if the bot actually owns voice in this guild (never blindly kick PC/HP!)
        try {
            if (botOwnedVoice) {
                voiceOwnership.sendVoiceState(client, gid, null, {
                    selfMute: false,
                    selfDeaf: false,
                });
                voiceOwnership.release(client, gid);
                message.reply('Disconnected and stopped music.');
            } else {
                message.reply('Bot is not connected to a voice channel in this server.');
            }
        } catch (error) {
            console.error(error);
            message.reply('Failed to leave voice channel.');
        }
    }
};
