'use strict';

/**
 * Shared per-client, per-guild voice ownership & gateway session helper.
 *
 * Prevents cross-module conflicts (Music / Recorder / Stream Badge / TTS)
 * and prevents voice state events from another Discord device (PC/mobile)
 * on the same user account from polluting or hijacking the bot's voice state.
 */

const clientOwnership = new WeakMap();

function getMap(client) {
    if (!client || typeof client !== 'object') return null;
    let map = clientOwnership.get(client);
    if (!map) {
        map = new Map();
        clientOwnership.set(client, map);
    }
    return map;
}

function claim(client, guildId, owner, channelId = null) {
    const map = getMap(client);
    const gid = String(guildId || '').trim();
    if (!map || !gid || !owner) return null;
    const entry = {
        owner: String(owner),
        channelId: channelId != null ? String(channelId) : null,
        updatedAt: Date.now(),
    };
    map.set(gid, entry);
    return entry;
}

function release(client, guildId, expectedOwner = null) {
    const map = getMap(client);
    const gid = String(guildId || '').trim();
    if (!map || !gid) return false;
    const cur = map.get(gid);
    if (!cur) return false;
    if (expectedOwner && cur.owner !== String(expectedOwner)) return false;
    return map.delete(gid);
}

function getEntry(client, guildId) {
    const map = getMap(client);
    const gid = String(guildId || '').trim();
    if (!map || !gid) return null;
    return map.get(gid) || null;
}

function getOwner(client, guildId) {
    const entry = getEntry(client, guildId);
    return entry ? entry.owner : null;
}

function getOwnedGuilds(client, owner = null) {
    const map = getMap(client);
    if (!map) return [];
    const out = [];
    for (const [guildId, entry] of map.entries()) {
        if (owner && entry.owner !== String(owner)) continue;
        out.push({
            guildId,
            owner: entry.owner,
            channelId: entry.channelId,
            updatedAt: entry.updatedAt,
        });
    }
    return out;
}

function getActiveGuildIds(client) {
    const map = getMap(client);
    const ids = new Set();
    if (map) {
        for (const gid of map.keys()) ids.add(gid);
    }
    return ids;
}

function getBotShardSessionIds(client) {
    const ids = new Set();
    const shards = client?.ws?.shards;
    if (shards && typeof shards.values === 'function') {
        for (const shard of shards.values()) {
            if (shard && typeof shard.sessionId === 'string' && shard.sessionId.trim()) {
                ids.add(shard.sessionId.trim());
            }
        }
    }
    if (typeof client?.ws?.sessionId === 'string' && client.ws.sessionId.trim()) {
        ids.add(client.ws.sessionId.trim());
    }
    return ids;
}

/**
 * Returns true when `packetSessionId` belongs to this selfbot's own gateway
 * session (or when shard session IDs are unavailable in mocks/before READY).
 * Returns false when the selfbot has known shard session ID(s) and the packet
 * carries a DIFFERENT session_id (e.g. user's PC/mobile Discord client).
 */
function isBotGatewaySession(client, packetSessionId) {
    const pktId = typeof packetSessionId === 'string' ? packetSessionId.trim() : '';
    const botIds = getBotShardSessionIds(client);
    if (botIds.size === 0) return true;
    if (!pktId) return true;
    return botIds.has(pktId);
}

function sendVoiceState(client, guildId, channelId, opts = {}) {
    if (!client || !guildId) return false;
    const payload = {
        op: 4,
        d: {
            guild_id: String(guildId),
            channel_id: channelId != null ? String(channelId) : null,
            self_mute: Boolean(opts.selfMute),
            self_deaf: Boolean(opts.selfDeaf),
        },
    };
    const guild = client.guilds?.cache?.get(String(guildId));
    const shards = client.ws?.shards;
    if (shards && shards.size > 0) {
        const sid = guild && guild.shardId != null ? guild.shardId : 0;
        const shard = shards.get(sid) || shards.first();
        if (shard && typeof shard.send === 'function') {
            shard.send(payload);
            return true;
        }
    }
    if (typeof client.ws?.broadcast === 'function') {
        client.ws.broadcast(payload);
        return true;
    }
    if (typeof client.ws?.send === 'function') {
        client.ws.send(payload);
        return true;
    }
    return false;
}

module.exports = {
    claim,
    release,
    getEntry,
    getOwner,
    getOwnedGuilds,
    getActiveGuildIds,
    getBotShardSessionIds,
    isBotGatewaySession,
    sendVoiceState,
};
