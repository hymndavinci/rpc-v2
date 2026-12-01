// Command Discord !rec [stop] (#32). Logika service (voice, rekam, merge,
// playback, metadata) tinggal di ./recService.js; file ini hanya berisi
// command + re-export service agar dashboard/routes/recorder.js dan
// pemanggil lain tidak berubah.
const service = require('./recService');
const { manager: streamBadgeManager } = require('../streaming/manager');

module.exports = {
    name: 'rec',
    category: 'Utility',
    description: 'Record all members audio in VC. Usage: !rec [stop]',
    async execute(message, args, client) {
        if (!message.guild) return;
        const sub = (args[0] || '').toLowerCase();
        
        if (sub === 'stop') {
            try {
                const session = service.getSession(client, message.guild.id);
                if (!session) return;
                await service.stopRecordingDirect(client, message.guild.id);
                message.channel.send('ok');
            } catch(e) {}
            return;
        }

        if (sub === 'bots') {
            const val = (args[1] || '').toLowerCase();
            if (val === 'off' || val === 'mute' || val === 'ignore') {
                service.setRecorderFilter(client, { ignoreBots: true });
                message.channel.send('Recorder: bot di-mute (hanya user yang direkam).');
            } else if (val === 'on' || val === 'unmute' || val === 'record') {
                service.setRecorderFilter(client, { ignoreBots: false });
                message.channel.send('Recorder: bot ikut direkam.');
            } else {
                const cfg = service.getRecorderFilter(client);
                message.channel.send(`Recorder ignore bots: ${cfg.ignoreBots ? 'ON (bot di-mute)' : 'OFF (bot direkam)'}. Pakai: !rec bots on|off`);
            }
            return;
        }

        if (sub === 'mute' || sub === 'unmute') {
            const rawTarget = args[1] || '';
            const targetId = rawTarget.replace(/[<@!>]/g, '').trim();
            if (!/^\d{5,32}$/.test(targetId)) {
                message.channel.send(`Pakai: !rec ${sub} <@user|userId>`);
                return;
            }
            service.setRecorderFilter(client, {
                toggleMuteUserId: targetId,
                muted: sub === 'mute',
            });
            message.channel.send(`Recorder: <@${targetId}> ${sub === 'mute' ? 'di-mute dari rekaman' : 'di-unmute'}.`);
            return;
        }

        // !rec Start logic
        if (service.getSession(client, message.guild.id)) return;
        
        let targetChannel = null;
        
        // Check if author is already in VC
        const member = message.guild.members.cache.get(message.author.id);
        if (member && member.voice && member.voice.channel) {
            targetChannel = member.voice.channel;
        }

        if (targetChannel) {
            try {
                const streamStatus = streamBadgeManager.getStatus(client.accountIndex || 1, client);
                if (streamStatus && streamStatus.isRunning && String(streamStatus.guildId) === String(message.guild.id)) {
                    await streamBadgeManager.stop(client.accountIndex || 1, { silent: true }).catch(() => {});
                }
                await service.startRecordingDirect(client, message.guild.id, targetChannel.id, message.author.tag);
                message.channel.send('ok');
            } catch(e) {}
        } else {
            // Not in VC, ask for ID
            const filter = m => m.author.id === message.author.id;
            const prompt = await message.channel.send('I am not in any voice channel pls send voice channel id');
            
            try {
                const collected = await message.channel.awaitMessages({ filter, max: 1, time: 30000, errors: ['time'] });
                const ans = collected.first().content.trim();
                const vChannel = message.guild.channels.cache.get(ans);
                
                if (vChannel && vChannel.isVoice()) {
                    const streamStatus = streamBadgeManager.getStatus(client.accountIndex || 1, client);
                    if (streamStatus && streamStatus.isRunning && String(streamStatus.guildId) === String(message.guild.id)) {
                        await streamBadgeManager.stop(client.accountIndex || 1, { silent: true }).catch(() => {});
                    }
                    await service.startRecordingDirect(client, message.guild.id, vChannel.id, message.author.tag);
                    message.channel.send('ok');
                }
            } catch (e) {}
        }
    },
    activeSessions: service.activeSessions,
    playbackPlayers: service.playbackPlayers,
    playbackProcesses: service.playbackProcesses,
    sessionKey: service.sessionKey,
    getSession: service.getSession,
    loadMeta: service.loadMeta,
    getRecorderFilter: service.getRecorderFilter,
    setRecorderFilter: service.setRecorderFilter,
    getVoiceChannelMembers: service.getVoiceChannelMembers,
    isUserBot: service.isUserBot,
    shouldIgnoreUser: service.shouldIgnoreUser,
    joinTargetVC: service.joinTargetVC,
    setSelfMuteDirect: service.setSelfMuteDirect,
    startRecordingDirect: service.startRecordingDirect,
    stopRecordingDirect: service.stopRecordingDirect,
    playRecordingDirect: service.playRecordingDirect,
    stopPlaybackDirect: service.stopPlaybackDirect,
    deleteRecordingDirect: service.deleteRecordingDirect,
    resolveRecordingPath: service.resolveRecordingPath
};
