const { manager: streamBadgeManager } = require('../streaming/manager');
const voiceOwnership = require('../utils/voiceOwnership');

function createIdentifier(query) {
    return /^(https?:\/\/|www\.)/i.test(query) ? query : `ytsearch:${query}`;
}

function formatDuration(ms) {
    const seconds = Math.floor(ms / 1000);
    const minutes = Math.floor(seconds / 60);
    const hours = Math.floor(minutes / 60);

    if (hours > 0) {
        return `${hours}:${String(minutes % 60).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
    }
    return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}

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

async function playLogic(client, guildId, query) {
    if (!client.lavalink) return { success: false, reason: 'Lavalink tidak aktif.' };
    if (!client.queueManager) return { success: false, reason: 'Queue manager tidak tersedia.' };
    if (client.ttsMap && typeof client.ttsMap.delete === 'function') {
        client.ttsMap.delete(String(guildId));
    }

    const identifier = createIdentifier(query);
    let result;
    try {
        result = await client.lavalink.loadTracks(identifier);
    } catch (e) {
        return { success: false, reason: e.message };
    }

    if (result.loadType === 'empty') return { success: false, reason: 'No results found' };
    if (result.loadType === 'error') return { success: false, reason: result.data?.message || 'Lavalink Error' };

    let track;
    if (result.loadType === 'track') track = result.data;
    else if (result.loadType === 'playlist') track = result.data?.tracks?.[0];
    else if (result.loadType === 'search') track = result.data?.[0];

    if (!track) return { success: false, reason: 'No track found' };

    let queue = client.queueManager.get(guildId);
    if (!queue) {
        queue = client.queueManager.create(guildId);
    }

    if (queue.nowPlaying) {
        client.queueManager.addSong(guildId, track);

        if (queue.autoplay && queue.songs.length < 5) {
            client.queueManager.fillAutoplayQueue(client, guildId);
        }

        return { success: true, type: 'queue', track };
    } else {
        const voiceState = client.lavalinkVoiceStates?.[guildId];
        if (!voiceState || !voiceState.token || !voiceState.sessionId || !voiceState.endpoint) {
            return { success: false, reason: 'Bot not connected to voice. Use !join first.' };
        }

        if (!voiceOwnership.getOwner(client, guildId)) {
            voiceOwnership.claim(client, guildId, 'music', voiceState.channelId || null);
        }

        client.queueManager.setNowPlaying(guildId, track);
        queue.paused = false;

        try {
            await client.lavalink.updatePlayer(guildId, track, voiceState, {
                volume: queue.volume,
                filters: queue.filters
            });
        } catch (err) {
            queue.nowPlaying = null;
            if (!queue.songs || queue.songs.length === 0) {
                client.queueManager.delete(guildId);
            }
            return { success: false, reason: err.message || 'Failed to start playback' };
        }

        if (queue.autoplay && queue.songs.length < 5) {
            client.queueManager.fillAutoplayQueue(client, guildId);
        }

        return { success: true, type: 'play', track };
    }
}

module.exports = {
    name: 'play',
    description: 'Play a song from YouTube or search query',
    playLogic,
    async execute(message, args, client) {
        if (!message.guild) return message.channel.send('```This command only works in servers```');
        if (!client.lavalink) return message.reply('Lavalink tidak aktif.');

        if (!args.length) return message.channel.send('```Please provide a song name or URL```');

        const guildId = message.guild.id;
        await cleanupSameGuildConflicts(client, guildId);

        // Cek apakah bot sudah di VC (via !join), kalau belum coba join dari VC user
        const voiceState = client.lavalinkVoiceStates?.[guildId];

        if (!voiceState || !voiceState.token || !voiceState.sessionId || !voiceState.endpoint) {
            // Bot belum join — coba join dari VC user
            const vcChannelId = message.member?.voice?.channelId
                || message.guild.members?.cache?.get(message.author.id)?.voice?.channelId
                || message.guild.voiceStates?.cache?.get(message.author.id)?.channelId
                || null;
            if (!vcChannelId) return message.channel.send('```Bot not in voice channel. Use !join first or join a VC```');

            voiceOwnership.claim(client, guildId, 'music', vcChannelId);
            const sent = voiceOwnership.sendVoiceState(client, guildId, vcChannelId, {
                selfMute: false,
                selfDeaf: false,
            });
            if (!sent) {
                voiceOwnership.release(client, guildId, 'music');
                return message.channel.send('```Failed to join voice channel (no active gateway shard)```');
            }

            // Wait for voiceState to be populated (poll every 200ms, max 5s)
            let waited = 0;
            while (waited < 5000) {
                await new Promise(resolve => setTimeout(resolve, 200));
                waited += 200;
                const vs = client.lavalinkVoiceStates?.[guildId];
                if (vs && vs.token && vs.sessionId && vs.endpoint) break;
            }

            const vsCheck = client.lavalinkVoiceStates?.[guildId];
            if (!vsCheck || !vsCheck.token || !vsCheck.sessionId || !vsCheck.endpoint) {
                voiceOwnership.release(client, guildId, 'music');
                return message.channel.send('```Voice connection timed out. Try !join first then !play```');
            }
        }

        try {
            const result = await playLogic(client, guildId, args.join(' '));

            if (!result.success) {
                return message.channel.send(`\`\`\`Error: ${result.reason}\`\`\``);
            }

            if (result.type === 'queue') {
                const q = client.queueManager.get(guildId);
                let response = '```\n';
                response += '╭─[ ADDED TO QUEUE ]─╮\n\n';
                response += `  Title: ${result.track.info.title}\n`;
                response += `  Artist: ${result.track.info.author}\n`;
                response += `  Position: ${q ? q.songs.length : '?'}\n`;
                response += '\n╰──────────────────────────────────╯\n```';
                message.channel.send(response);
            } else {
                let response = '```\n';
                response += '╭─[ NOW PLAYING ]─╮\n\n';
                response += `  🎵 ${result.track.info.title}\n`;
                response += `  👤 ${result.track.info.author}\n`;
                response += `  ⏱️ ${formatDuration(result.track.info.length)}\n`;
                response += '\n╰──────────────────────────────────╯\n```';
                message.channel.send(response);

                const queue = client.queueManager.get(guildId);
                if (queue) queue.textChannel = message.channel;
            }

            if (message.deletable) message.delete().catch(() => { });

        } catch (err) {
            console.error('[Play Error]:', err);
            message.channel.send(`\`\`\`js\n❌ Error: ${err.message}\n\`\`\``);
        }
    },
};