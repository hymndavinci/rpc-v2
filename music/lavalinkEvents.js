// Handler event Lavalink + voice gateway (#26) — dipindah verbatim dari
// index.js. Dipanggil sekali per client di startClient(), hanya bila
// client.lavalink ada (guard tetap di index.js).
//
//   attachLavalinkHandlers(client, { index, clientQueue, voiceStates })
//     index:        nomor akun (1-based, untuk prefix log)
//     clientQueue:  instans music/queue milik client ini
//     voiceStates:  map guildId -> { sessionId, token, endpoint, ... }
function attachLavalinkHandlers(client, { index, clientQueue, voiceStates }) {
    client.ws.on('VOICE_STATE_UPDATE', (packet) => {
        if (!client.user || packet.user_id !== client.user.id) return;

        const guildId = packet.guild_id;

        if (!packet.channel_id) {
            delete voiceStates[guildId];
            if (client._muteState) delete client._muteState[guildId];
            if (client._deafState) delete client._deafState[guildId];
            console.log(`[Akun ${index}] [Voice] Left voice channel for guild ${guildId}`);
            return;
        }

        if (!voiceStates[guildId]) voiceStates[guildId] = {};
        if (!client._muteState) client._muteState = {};
        if (!client._deafState) client._deafState = {};

        voiceStates[guildId].sessionId = packet.session_id;
        voiceStates[guildId].updatedAt = Date.now();
        voiceStates[guildId].channelId = packet.channel_id;
        client._muteState[guildId] = Boolean(packet.self_mute);
        client._deafState[guildId] = Boolean(packet.self_deaf);

        console.log(`[Akun ${index}] [Voice] State update for guild ${guildId}`);
    });

    client.ws.on('VOICE_SERVER_UPDATE', (packet) => {
        const guildId = packet.guild_id;

        if (!voiceStates[guildId]) voiceStates[guildId] = {};

        voiceStates[guildId].token = packet.token;
        voiceStates[guildId].updatedAt = Date.now();
        voiceStates[guildId].endpoint = packet.endpoint;

        console.log(`[Akun ${index}] [Voice] Server update for guild ${guildId}`);
    });

    client.lavalink.on('ready', async () => {
        console.log(`[Akun ${index}] [Lavalink] Session established`);

        const allQueues = clientQueue.getAll();

        for (const [guildId, queue] of allQueues) {
            const voiceState = voiceStates[guildId];

            if (!voiceState || !voiceState.token || !voiceState.sessionId || !voiceState.endpoint) {
                if (queue.nowPlaying || queue.songs.length > 0) {
                    console.warn(`[Akun ${index}] [Resume] voiceState not ready for guild ${guildId}, skip`);
                }
                continue;
            }

            if (!queue.nowPlaying && queue.songs.length > 0) {
                const nextSong = clientQueue.getNext(guildId);
                if (nextSong) clientQueue.setNowPlaying(guildId, nextSong);
            }

            if (!queue.nowPlaying) continue;

            try {
                console.log(`[Akun ${index}] [Resume] Restoring player for guild ${guildId}: ${queue.nowPlaying.info.title}`);

                await client.lavalink.updatePlayer(guildId, queue.nowPlaying, voiceState, {
                    volume: queue.volume,
                    filters: queue.filters,
                    paused: queue.paused
                });

                if (queue.textChannel) {
                    queue.textChannel.send('```⚡ Lavalink reconnected — resuming playback```').catch(() => {});
                }
            } catch (err) {
                console.error(`[Akun ${index}] [Resume] Failed to restore player for guild ${guildId}:`, err);

                if (queue.textChannel) {
                    queue.textChannel.send('```❌ Lavalink reconnected but failed to resume playback. Please play again.```').catch(() => {});
                }
            }
        }
    });

    client.lavalink.on('event', async (evt) => {
        console.log(`[Akun ${index}] [Lavalink Event] Type: ${evt.type}, Guild: ${evt.guildId}`);

        if (evt.type === 'TrackEndEvent') {
            try {
                if (evt.reason === 'finished' || evt.reason === 'loadFailed') {
                    const queue = clientQueue.get(evt.guildId);
                    if (!queue) return;

                    if (queue.nowPlaying) {
                        if (evt.reason === 'loadFailed') {
                            clientQueue.addToHistory(evt.guildId, queue.nowPlaying);
                        } else if (queue.loop === 'track') {
                            queue.songs.unshift(queue.nowPlaying);
                        } else if (queue.loop === 'queue') {
                            clientQueue.addToHistory(evt.guildId, queue.nowPlaying);
                            clientQueue.addSong(evt.guildId, queue.nowPlaying);
                        } else {
                            clientQueue.addToHistory(evt.guildId, queue.nowPlaying);
                        }
                    }

                    let nextSong = clientQueue.getNext(evt.guildId);

                    if (queue.autoplay && queue.songs.length < 5) {
                        await clientQueue.fillAutoplayQueue(client, evt.guildId);
                        if (!nextSong) {
                            nextSong = clientQueue.getNext(evt.guildId);
                        }
                    }

                    if (!nextSong) {
                        await client.lavalink.destroyPlayer(evt.guildId).catch(() => {});
                        clientQueue.delete(evt.guildId);

                        if (queue.textChannel) {
                            queue.textChannel.send('```Queue finished' + (queue.autoplay ? ' (Autoplay failed to find songs)' : '') + '```').catch(() => {});
                        }

                        return;
                    }

                    clientQueue.setNowPlaying(evt.guildId, nextSong);
                    const voiceState = voiceStates[evt.guildId];

                    if (voiceState && voiceState.token && voiceState.sessionId && voiceState.endpoint) {
                        try {
                            await client.lavalink.updatePlayer(evt.guildId, nextSong, voiceState, {
                                volume: queue.volume,
                                filters: queue.filters
                            });

                            if (queue.textChannel) {
                                let nowPlayingMsg = '```\n';
                                nowPlayingMsg += '╭─[ NOW PLAYING ]─╮\n\n';
                                nowPlayingMsg += `  🎵 ${nextSong.info.title}\n`;
                                nowPlayingMsg += `  👤 ${nextSong.info.author}\n`;
                                nowPlayingMsg += '\n╰──────────────────────────────────╯\n```';

                                queue.textChannel.send(nowPlayingMsg).catch(() => {});
                            }
                        } catch (err) {
                            console.error(`[Akun ${index}] [Auto-play Error]:`, err);

                            queue.songs.unshift(nextSong);
                            queue.nowPlaying = null;

                            if (queue.textChannel) {
                                queue.textChannel.send('```⚠️ Error playing next song, will retry on reconnect```').catch(() => {});
                            }
                        }
                    } else {
                        console.warn(`[Akun ${index}] [TrackEnd] voiceState not ready for guild ${evt.guildId}, re-queuing song`);
                        queue.songs.unshift(nextSong);
                        queue.nowPlaying = null;
                    }
                }
            } catch (err) {
                console.error(`[Akun ${index}] [TrackEnd Error]:`, err);
            }
        }
    });

    client.lavalink.on('playerUpdate', (packet) => {
        const queue = clientQueue.get(packet.guildId);

        if (queue && packet.state) {
            queue.position = packet.state.position;
            queue.lastUpdate = Date.now();
        }
    });
}

module.exports = { attachLavalinkHandlers };
