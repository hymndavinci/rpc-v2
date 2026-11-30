const gTTS = require('gtts');
const fs = require('fs');
const path = require('path');
const { manager: streamBadgeManager } = require('../streaming/manager');
const recService = require('./recService');
const voiceOwnership = require('../utils/voiceOwnership');

let _voiceModule = null;
function getVoice() {
    if (!_voiceModule) {
        _voiceModule = require('@discordjs/voice');
    }
    return _voiceModule;
}

function _setVoiceModule(mod) {
    _voiceModule = mod || null;
}

function scheduleDelete(msg, delayMs) {
    if (!msg || typeof msg.delete !== 'function') return;
    const timer = setTimeout(() => {
        try { Promise.resolve(msg.delete()).catch(() => {}); } catch {}
    }, delayMs);
    if (typeof timer.unref === 'function') timer.unref();
}

if (!process.env.FFMPEG_PATH) {
    try {
        const ffmpegPath = require('ffmpeg-static');
        if (ffmpegPath) process.env.FFMPEG_PATH = ffmpegPath;
    } catch (e) {
        console.warn('ffmpeg-static not found');
    }
}


const audioPlayers = new Map();

function getAudioPlayer(client, guildId) {
    const key = `${client?.user?.id || 'default'}:${guildId}`;
    if (!audioPlayers.has(key)) {
        const { createAudioPlayer, NoSubscriberBehavior } = getVoice();
        const player = createAudioPlayer({
            behaviors: {
                noSubscriber: NoSubscriberBehavior.Play
            }
        });
        audioPlayers.set(key, player);

        player.on('error', error => {
            console.error('[TTS Player] Error:', error.message);
        });
    }
    return audioPlayers.get(key);
}

async function speak(message, client) {
    if (!message.content) return;

    const tempFileName = `tts_${message.guild.id}_${Date.now()}.mp3`;
    const tempPath = path.join(__dirname, '..', 'data', 'temp', tempFileName);

    const tempDir = path.dirname(tempPath);
    if (!fs.existsSync(tempDir)) {
        fs.mkdirSync(tempDir, { recursive: true });
    }

    try {
        const text = message.content;
        const gtts = new gTTS(text, 'en');

        gtts.save(tempPath, async (err, result) => {
            if (err) {
                console.error('[TTS] Save Error:', err);
                try { if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath); } catch (e) {}
                return;
            }

            try {
                const { getVoiceConnection, createAudioResource, AudioPlayerStatus } = getVoice();
                const connection = getVoiceConnection(message.guild.id, client.user.id);
                if (!connection) {
                    try { if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath); } catch (e) {}
                    if (client.ttsMap) client.ttsMap.delete(message.guild.id);
                    voiceOwnership.release(client, message.guild.id, 'tts');
                    return;
                }

                const player = getAudioPlayer(client, message.guild.id);
                connection.subscribe(player);

                const resource = createAudioResource(tempPath, {
                    inlineVolume: true
                });
                resource.volume.setVolume(1);

                player.play(resource);

                const MAX_TTS_DURATION = 60000;
                const safetyCleanup = setTimeout(() => {
                    try { if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath); } catch (e) {}
                }, MAX_TTS_DURATION);

                const cleanup = () => {
                    clearTimeout(safetyCleanup);
                    try { if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath); } catch (e) {}
                };

                player.once(AudioPlayerStatus.Idle, cleanup);
                player.once('error', cleanup);

            } catch (playError) {
                console.error('[TTS] Play Error:', playError);
                try { if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath); } catch (e) { }
            }
        });

    } catch (error) {
        console.error('[TTS] Execution Error:', error);
    }
}

module.exports = {
    name: 'tts',
    description: 'Toggle TTS mode. Usage: !tts on/off',
    category: 'Music',
    async execute(message, args, client) {
        if (!message.guild) return message.reply('Server only');

        const guildId = message.guild.id;
        const mode = args[0] ? args[0].toLowerCase() : null;

        if (mode === 'on') {
            const { getVoiceConnection, joinVoiceChannel } = getVoice();
            const ownedEntry = voiceOwnership.getEntry(client, guildId);
            const existingConn = client.user?.id ? getVoiceConnection(guildId, client.user.id) : null;

            // Resolve target VC safely (owned bot voice channel -> existing @discordjs/voice -> bot's gateway VC -> author's VC)
            let targetVC = null;
            if (ownedEntry?.channelId) {
                targetVC = message.guild.channels?.cache?.get(ownedEntry.channelId) || null;
            }
            if (!targetVC && existingConn?.joinConfig?.channelId) {
                targetVC = message.guild.channels?.cache?.get(existingConn.joinConfig.channelId) || null;
            }
            if (!targetVC) {
                const botMember = message.guild.me
                    || await message.guild.members?.fetch?.(client.user.id).catch(() => null);
                if (botMember?.voice?.channel) {
                    const vsSid = botMember.voice.sessionId;
                    if (!vsSid || voiceOwnership.isBotGatewaySession(client, vsSid)) {
                        targetVC = botMember.voice.channel;
                    }
                }
            }
            if (!targetVC && message.member?.voice?.channel) {
                targetVC = message.member.voice.channel;
            }

            if (!targetVC) {
                return Promise.resolve(message.reply('hmm use `!join <channel_id>` first.'))
                    .then(m => scheduleDelete(m, 5000));
            }

            // Stop Stream Badge ONLY if running in the SAME guild
            const streamStatus = streamBadgeManager.getStatus(client.accountIndex || 1, client);
            if (streamStatus && streamStatus.isRunning && String(streamStatus.guildId) === String(guildId)) {
                await streamBadgeManager.stop(client.accountIndex || 1, { silent: true }).catch(() => {});
            }

            // Stop active Recorder session in this guild if any
            if (recService.getSession(client, guildId)) {
                await recService.stopRecordingDirect(client, guildId).catch(() => {});
            }

            // UNCONDITIONALLY clean up Music / Lavalink for this guild (not gated inside oldConnection)
            let hadVoiceCleanup = false;
            const hasMusicQueue = Boolean(
                client.queueManager
                && typeof client.queueManager.has === 'function'
                && client.queueManager.has(guildId)
            );
            const isMusicOwner = voiceOwnership.getOwner(client, guildId) === 'music';
            if (client.lavalink && (hasMusicQueue || isMusicOwner)) {
                if (typeof client.lavalink.destroyPlayer === 'function') {
                    try { await client.lavalink.destroyPlayer(guildId); } catch {}
                }
                if (client.queueManager && typeof client.queueManager.delete === 'function') {
                    try { client.queueManager.delete(guildId); } catch {}
                }
                if (client.lavalinkVoiceStates && typeof client.lavalinkVoiceStates === 'object') {
                    try { delete client.lavalinkVoiceStates[guildId]; } catch {}
                }
                voiceOwnership.release(client, guildId, 'music');
                hadVoiceCleanup = true;
            } else if (isMusicOwner) {
                if (client.queueManager && typeof client.queueManager.delete === 'function') {
                    try { client.queueManager.delete(guildId); } catch {}
                }
                if (client.lavalinkVoiceStates && typeof client.lavalinkVoiceStates === 'object') {
                    try { delete client.lavalinkVoiceStates[guildId]; } catch {}
                }
                voiceOwnership.release(client, guildId, 'music');
            }

            const oldConnection = client.user?.id ? getVoiceConnection(guildId, client.user.id) : null;
            if (oldConnection && typeof oldConnection.destroy === 'function') {
                try { oldConnection.destroy(); } catch {}
                hadVoiceCleanup = true;
            }

            if (hadVoiceCleanup) {
                await new Promise(resolve => setTimeout(resolve, 1000));
            }

            try {
                const targetGuild = targetVC.guild || message.guild;
                joinVoiceChannel({
                    channelId: targetVC.id,
                    guildId: targetGuild.id,
                    group: client.user.id,
                    adapterCreator: targetGuild.voiceAdapterCreator,
                    selfDeaf: false,
                });

                voiceOwnership.claim(client, guildId, 'tts', targetVC.id);

                if (!client.ttsMap) client.ttsMap = new Map();
                client.ttsMap.set(guildId, message.channel.id);

                const reply = await message.reply(`ok\nI have rejoined ${targetVC.name}. I will now speak incoming messages.`);
                scheduleDelete(reply, 10000);

            } catch (error) {
                console.error(error);
                message.reply('Failed to join voice channel');
            }

        } else if (mode === 'off') {
            if (client.ttsMap) client.ttsMap.delete(guildId);

            if (voiceOwnership.getOwner(client, guildId) === 'tts') {
                try {
                    const { getVoiceConnection } = getVoice();
                    const conn = client.user?.id ? getVoiceConnection(guildId, client.user.id) : null;
                    if (conn && typeof conn.destroy === 'function') {
                        conn.destroy();
                    }
                } catch {}
                voiceOwnership.release(client, guildId, 'tts');
            }

            const reply = await message.reply('ok');
            scheduleDelete(reply, 5000);

        } else {
            message.reply('try `!tts on` or `!tts off`');
        }
    },
    speak,
    _setVoiceModule,
};
