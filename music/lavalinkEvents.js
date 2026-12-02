// Handler event Lavalink + voice gateway (#26) — dipindah verbatim dari
// index.js. Dipanggil sekali per client di startClient(), hanya bila
// client.lavalink ada (guard tetap di index.js).
//
//   attachLavalinkHandlers(client, { index, clientQueue, voiceStates })
//     index:        nomor akun (1-based, untuk prefix log)
//     clientQueue:  instans music/queue milik client ini
//     voiceStates:  map guildId -> { sessionId, token, endpoint, ... }
const voiceOwnership = require('../utils/voiceOwnership');

function attachLavalinkHandlers(client, { index, clientQueue, voiceStates }) {
    const clearGuildMusicState = (guildId, { destroyPlayer = true } = {}) => {
        delete voiceStates[guildId];
        if (client._muteState) delete client._muteState[guildId];
        if (client._deafState) delete client._deafState[guildId];
        voiceOwnership.release(client, guildId, 'music');
        if (clientQueue && typeof clientQueue.delete === 'function') {
            clientQueue.delete(guildId);
        }
        if (client.queueManager && client.queueManager !== clientQueue && typeof client.queueManager.delete === 'function') {
            client.queueManager.delete(guildId);
        }
        if (destroyPlayer && client.lavalink && typeof client.lavalink.destroyPlayer === 'function') {
            client.lavalink.destroyPlayer(guildId).catch(() => {});
        }
    };

    const guildTransitionLocks = new Map();

    const withGuildTransitionLock = (guildId, fn) => {
        const gid = String(guildId || '');
        const prev = guildTransitionLocks.get(gid) || Promise.resolve();
        const run = prev.then(() => fn(), () => fn());
        const tail = run.then(() => {}, () => {});
        guildTransitionLocks.set(gid, tail);
        tail.finally(() => {
            if (guildTransitionLocks.get(gid) === tail) {
                guildTransitionLocks.delete(gid);
            }
        });
        return run;
    };

    const _advanceAfterTrackEventUnlocked = async (
        guildId,
        { reason = 'finished', skipLoop = false, failedTrackEncoded = null, expectedTrackEncoded = null } = {}
    ) => {
        const queue = clientQueue.get(guildId);
        if (!queue) return;

        // Guard inside the per-guild transition lock so stale or duplicate events never skip newly started tracks
        if (
            expectedTrackEncoded
            && queue.nowPlaying?.encoded
            && expectedTrackEncoded !== queue.nowPlaying.encoded
        ) {
            return;
        }
        if (
            reason === 'loadFailed'
            && expectedTrackEncoded
            && !failedTrackEncoded
            && queue._lastFailedTrackEncoded === expectedTrackEncoded
            && (Date.now() - (queue._lastFailedAt || 0)) < 10000
        ) {
            queue._lastFailedTrackEncoded = null;
            queue._lastFailedAt = 0;
            return;
        }

        if (queue.nowPlaying) {
            if (reason === 'loadFailed' || skipLoop) {
                clientQueue.addToHistory(guildId, queue.nowPlaying);
            } else if (queue.loop === 'track') {
                queue.songs.unshift(queue.nowPlaying);
            } else if (queue.loop === 'queue') {
                clientQueue.addToHistory(guildId, queue.nowPlaying);
                clientQueue.addSong(guildId, queue.nowPlaying);
            } else {
                clientQueue.addToHistory(guildId, queue.nowPlaying);
            }
        }

        if (failedTrackEncoded) {
            queue._lastFailedTrackEncoded = failedTrackEncoded;
            queue._lastFailedAt = Date.now();
        }

        let nextSong = clientQueue.getNext(guildId);

        if (queue.autoplay && queue.songs.length < 5) {
            await clientQueue.fillAutoplayQueue(client, guildId);
            if (!nextSong) {
                nextSong = clientQueue.getNext(guildId);
            }
        }

        if (!nextSong) {
            await client.lavalink.destroyPlayer(guildId).catch(() => {});
            clientQueue.delete(guildId);

            if (queue.textChannel) {
                queue.textChannel.send('```Queue finished' + (queue.autoplay ? ' (Autoplay failed to find songs)' : '') + '```').catch(() => {});
            }

            return;
        }

        clientQueue.setNowPlaying(guildId, nextSong);
        queue.paused = false;
        const voiceState = voiceStates[guildId];

        if (voiceState && voiceState.token && voiceState.sessionId && voiceState.endpoint) {
            try {
                await client.lavalink.updatePlayer(guildId, nextSong, voiceState, {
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
            console.warn(`[Akun ${index}] [TrackEnd] voiceState not ready for guild ${guildId}, re-queuing song`);
            queue.songs.unshift(nextSong);
            queue.nowPlaying = null;
        }
    };

    const advanceAfterTrackEvent = (guildId, options = {}) =>
        withGuildTransitionLock(guildId, () => _advanceAfterTrackEventUnlocked(guildId, options));

    client.ws.on('VOICE_STATE_UPDATE', (packet) => {
        if (!packet || !client.user || packet.user_id !== client.user.id) return;
        if (!voiceOwnership.isBotGatewaySession(client, packet.session_id)) return;

        const guildId = packet.guild_id;
        if (!guildId) return;

        const owner = voiceOwnership.getOwner(client, guildId);
        if (owner && owner !== 'music') return;

        if (!packet.channel_id) {
            const hadMusicState = owner === 'music'
                || Boolean(voiceStates[guildId])
                || Boolean(clientQueue?.get?.(guildId))
                || Boolean(client.queueManager?.get?.(guildId))
                || Boolean(client._muteState && Object.hasOwn(client._muteState, guildId))
                || Boolean(client._deafState && Object.hasOwn(client._deafState, guildId));

            if (hadMusicState) {
                clearGuildMusicState(guildId, { destroyPlayer: true });
                console.log(`[Akun ${index}] [Voice] Left voice channel for guild ${guildId}`);
            }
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

        if (owner === 'music') {
            voiceOwnership.claim(client, guildId, 'music', packet.channel_id);
        }

        console.log(`[Akun ${index}] [Voice] State update for guild ${guildId}`);
    });

    client.ws.on('VOICE_SERVER_UPDATE', (packet) => {
        if (!packet || !packet.guild_id) return;
        const guildId = packet.guild_id;

        const owner = voiceOwnership.getOwner(client, guildId);
        if (owner && owner !== 'music') return;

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
            const owner = voiceOwnership.getOwner(client, guildId);
            if (owner && owner !== 'music') continue;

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
        if (!evt) return;
        console.log(`[Akun ${index}] [Lavalink Event] Type: ${evt.type}, Guild: ${evt.guildId}`);

        if (evt.type === 'WebSocketClosedEvent') {
            const code = Number(evt.code);
            console.warn(`[Akun ${index}] [Lavalink WS Closed] Guild: ${evt.guildId}, Code: ${code}, ByRemote: ${Boolean(evt.byRemote)}, Reason: ${evt.reason || ''}`);
            if (code === 4014 || code === 4006) {
                const owner = voiceOwnership.getOwner(client, evt.guildId);
                if (!owner || owner === 'music') {
                    clearGuildMusicState(evt.guildId, { destroyPlayer: true });
                }
            }
            return;
        }

        if (evt.type === 'TrackExceptionEvent') {
            try {
                const errMsg = evt.exception?.message || evt.exception?.cause || 'Unknown track exception';
                console.warn(`[Akun ${index}] [TrackException] Guild ${evt.guildId}: ${errMsg} (severity=${evt.exception?.severity || 'unknown'})`);
                const queue = clientQueue.get(evt.guildId);
                if (!queue) return;
                const failedEncoded = evt.track?.encoded || null;
                if (failedEncoded && queue.nowPlaying?.encoded && queue.nowPlaying.encoded !== failedEncoded) {
                    return;
                }
                await advanceAfterTrackEvent(evt.guildId, {
                    reason: 'loadFailed',
                    skipLoop: true,
                    failedTrackEncoded: failedEncoded || queue.nowPlaying?.encoded || null,
                    expectedTrackEncoded: failedEncoded,
                });
            } catch (err) {
                console.error(`[Akun ${index}] [TrackException Handler Error]:`, err);
            }
            return;
        }

        if (evt.type === 'TrackStuckEvent') {
            try {
                console.warn(`[Akun ${index}] [TrackStuck] Guild ${evt.guildId}: thresholdMs=${evt.thresholdMs}`);
                const queue = clientQueue.get(evt.guildId);
                if (!queue) return;
                const stuckEncoded = evt.track?.encoded || null;
                if (stuckEncoded && queue.nowPlaying?.encoded && queue.nowPlaying.encoded !== stuckEncoded) {
                    return;
                }
                await advanceAfterTrackEvent(evt.guildId, {
                    reason: 'loadFailed',
                    skipLoop: true,
                    failedTrackEncoded: stuckEncoded || queue.nowPlaying?.encoded || null,
                    expectedTrackEncoded: stuckEncoded,
                });
            } catch (err) {
                console.error(`[Akun ${index}] [TrackStuck Handler Error]:`, err);
            }
            return;
        }

        if (evt.type === 'TrackEndEvent') {
            try {
                if (evt.reason === 'finished' || evt.reason === 'loadFailed') {
                    const queue = clientQueue.get(evt.guildId);
                    if (!queue) return;

                    const endedEncoded = evt.track?.encoded || null;
                    if (evt.reason === 'finished' && evt.track?.encoded && queue.nowPlaying?.encoded && evt.track.encoded !== queue.nowPlaying.encoded) {
                        return;
                    }

                    // Prevent double-skipping when TrackExceptionEvent/TrackStuckEvent already advanced this track
                    if (
                        evt.reason === 'loadFailed'
                        && endedEncoded
                        && queue._lastFailedTrackEncoded === endedEncoded
                        && (Date.now() - (queue._lastFailedAt || 0)) < 10000
                    ) {
                        queue._lastFailedTrackEncoded = null;
                        queue._lastFailedAt = 0;
                        return;
                    }

                    await advanceAfterTrackEvent(evt.guildId, {
                        reason: evt.reason,
                        expectedTrackEncoded: endedEncoded,
                    });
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
