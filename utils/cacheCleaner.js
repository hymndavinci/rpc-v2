const fs = require('fs');
const path = require('path');
const { atomicWriteJson } = require('./atomicJson');
const voiceOwnership = require('./voiceOwnership');

const CACHE_DIR = path.join(__dirname, '..', 'data', 'runtime-cache');
if (!fs.existsSync(CACHE_DIR)) {
    try {
        fs.mkdirSync(CACHE_DIR, { recursive: true });
    } catch (_) {}
}

function safeSize(cache) {
    return cache && typeof cache.size === 'number' ? cache.size : 0;
}

function safeSweep(cache, fn) {
    if (!cache) return 0;
    try {
        if (typeof cache.sweep === 'function') return cache.sweep(fn);
        if (typeof cache.clear === 'function') {
            const before = safeSize(cache);
            cache.clear();
            return before;
        }
    } catch (_) {}
    return 0;
}

function safeClear(cache) {
    if (!cache) return 0;
    try {
        const before = safeSize(cache);
        if (typeof cache.clear === 'function') cache.clear();
        else if (typeof cache.sweep === 'function') cache.sweep(() => true);
        return before;
    } catch (_) {
        return 0;
    }
}

function snapshotClient(client, index) {
    if (!client || !client.user) return;
    try {
        const guilds = [];
        for (const guild of client.guilds.cache.values()) {
            guilds.push({
                id: guild.id,
                name: guild.name,
                memberCount: guild.memberCount || 0,
                channels: guild.channels?.cache ? guild.channels.cache.size : 0,
                membersCached: guild.members?.cache ? guild.members.cache.size : 0,
                voiceStatesCached: guild.voiceStates?.cache ? guild.voiceStates.cache.size : 0,
            });
        }

        const payload = {
            account: index,
            userId: client.user.id,
            tag: client.user.tag,
            time: Date.now(),
            cache: {
                guilds: safeSize(client.guilds?.cache),
                channels: safeSize(client.channels?.cache),
                users: safeSize(client.users?.cache),
            },
            guilds,
        };

        atomicWriteJson(path.join(CACHE_DIR, `account_${index}.json`), payload, 0);
    } catch (e) {
        console.error(`[DiskCache] snapshot failed account ${index}:`, e.message);
    }
}

function sweepClient(client, index, opts = {}) {
    if (!client || !client.user) return { removed: 0 };

    const aggressive = !!opts.aggressive;
    const preserveUsers = new Set([client.user.id]);
    const preserveChannels = new Set();
    const activeGuildIds = voiceOwnership.getActiveGuildIds(client);

    try {
        for (const owned of voiceOwnership.getOwnedGuilds(client)) {
            if (owned?.channelId) preserveChannels.add(String(owned.channelId));
        }
    } catch (_) {}

    try {
        const queues = client.queueManager?.getAll ? client.queueManager.getAll() : new Map();
        for (const [, q] of queues) {
            if (q?.textChannelId) preserveChannels.add(q.textChannelId);
            const vcId = q?.voiceChannelId || q?.voiceChannel?.id;
            if (vcId) preserveChannels.add(vcId);
            if (q?.requester) preserveUsers.add(q.requester);
        }
    } catch (_) {}

    const before = {
        users: safeSize(client.users?.cache),
        channels: safeSize(client.channels?.cache),
        members: 0,
        messages: 0,
        presences: 0,
        voiceStates: 0,
    };

    let removed = 0;

    try {
        // Messages are the worst long-runtime RAM sink. They can always be fetched again.
        for (const channel of client.channels.cache.values()) {
            if (channel?.messages?.cache) {
                before.messages += channel.messages.cache.size;
                removed += safeClear(channel.messages.cache);
            }
        }
    } catch (_) {}

    try {
        for (const guild of client.guilds.cache.values()) {
            const isActiveVoiceGuild = activeGuildIds.has(String(guild.id));

            // Keep members cache intact for guilds with active voice ownership
            // (e.g. Recorder needs member/bot info and displayNames mid-session).
            if (guild.members?.cache) {
                before.members += guild.members.cache.size;
                if (isActiveVoiceGuild) {
                    if (typeof guild.members.cache.forEach === 'function') {
                        guild.members.cache.forEach((m, id) => {
                            const uid = String(id || m?.id || '');
                            if (uid) preserveUsers.add(uid);
                        });
                    }
                } else {
                    removed += safeSweep(guild.members.cache, m => m.id !== client.user.id);
                }
            }

            // Presence cache is useless for this bot and grows on busy servers.
            if (guild.presences?.cache) {
                before.presences += guild.presences.cache.size;
                removed += safeClear(guild.presences.cache);
            }

            // Keep own voice state, preserved channels, and active voice-owned guilds.
            if (guild.voiceStates?.cache) {
                before.voiceStates += guild.voiceStates.cache.size;
                if (isActiveVoiceGuild) {
                    if (typeof guild.voiceStates.cache.forEach === 'function') {
                        guild.voiceStates.cache.forEach((vs, id) => {
                            const uid = String(id || vs?.id || '');
                            if (uid) preserveUsers.add(uid);
                        });
                    }
                } else {
                    removed += safeSweep(guild.voiceStates.cache, vs => {
                        if (!vs) return true;
                        if (vs.id === client.user.id) return false;
                        if (vs.channelId && preserveChannels.has(vs.channelId)) return false;
                        return aggressive ? true : false;
                    });
                }
            }
        }
    } catch (_) {}

    try {
        removed += safeSweep(client.users.cache, u => !preserveUsers.has(u.id));
    } catch (_) {}

    try {
        // Channel cache can be rebuilt by Discord events/routes. Keep active queue channels.
        if (aggressive) {
            removed += safeSweep(client.channels.cache, c => {
                if (!c || !c.id) return true;
                if (preserveChannels.has(c.id)) return false;
                // Keep guild text/voice channels lightly; remove DM/thread-ish caches first.
                if (!c.guild) return true;
                return false;
            });
        }
    } catch (_) {}

    try {
        // Trim lavalink voice state map for inactive guilds.
        if (client.lavalinkVoiceStates) {
            const queues = client.queueManager?.getAll ? client.queueManager.getAll() : new Map();
            const now = Date.now();
            for (const [guildId, state] of Object.entries(client.lavalinkVoiceStates)) {
                if (queues.has(guildId)) continue;
                if (voiceOwnership.getOwner(client, guildId) === 'music') continue;
                if (!state.updatedAt || now - state.updatedAt > 30 * 60 * 1000) {
                    delete client.lavalinkVoiceStates[guildId];
                }
            }
        }
    } catch (_) {}

    const after = {
        users: safeSize(client.users?.cache),
        channels: safeSize(client.channels?.cache),
    };

    if (removed > 0 || opts.log) {
        console.log(`[LowMemSweep] Akun ${index}: removed=${removed} users ${before.users}→${after.users}, channels ${before.channels}→${after.channels}, msg=${before.messages}, members=${before.members}, presences=${before.presences}, voice=${before.voiceStates}`);
    }

    return { removed, before, after };
}

function snapshotAndSweep(client, index, opts = {}) {
    snapshotClient(client, index);
    return sweepClient(client, index, opts);
}

module.exports = { snapshotClient, sweepClient, snapshotAndSweep };
