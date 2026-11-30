/**
 * Tests for Music & Lavalink voice isolation and reliability:
 * - lavalinkEvents gateway session filtering, cross-module ownership protection,
 *   disconnect cleanup, WebSocketClosedEvent, TrackExceptionEvent, TrackStuckEvent
 * - /api/music/status and /api/live-summary isolation from user's PC/HP guild.me.voice
 * - /api/music/loop normalizing 'none' -> 'off'
 * - /api/music/leave, /api/music/stop, /api/music/mute, /api/music/deaf isolation
 * - commands/play.js rollback on updatePlayer failure & commands/left.js isolation
 */
'use strict';

require('./helpers/env');
require('./helpers/stubs');

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');

const Queue = require('../music/queue');
const voiceOwnership = require('../utils/voiceOwnership');
const { attachLavalinkHandlers } = require('../music/lavalinkEvents');
const musicRoutes = require('../dashboard/music.routes');
const homeRoutes = require('../dashboard/home.routes');
const playCmd = require('../commands/play');
const leftCmd = require('../commands/left');

function makeTrack(id, title = `Track ${id}`) {
    return {
        encoded: `enc-${id}`,
        info: {
            identifier: `id-${id}`,
            title,
            author: `Author ${id}`,
            length: 180000,
            uri: `https://example.com/watch?v=${id}`,
            sourceName: 'youtube',
        },
    };
}

function makeMockClient({ botSessionId = 'bot-sess-1', userId = 'user-self' } = {}) {
    const ws = new EventEmitter();
    const sentPayloads = [];
    const shard = {
        id: 0,
        sessionId: botSessionId,
        send: (payload) => { sentPayloads.push(payload); },
    };
    const shards = new Map([[0, shard]]);
    shards.first = () => shard;
    ws.shards = shards;

    const lavalink = new EventEmitter();
    const destroyCalls = [];
    const updateCalls = [];
    lavalink.destroyPlayer = async (guildId) => { destroyCalls.push(guildId); };
    lavalink.updatePlayer = async (guildId, track, vs, opts) => {
        updateCalls.push({ guildId, track, vs, opts });
    };
    lavalink.updatePlayerProperties = async () => {};

    const queueManager = new Queue();
    const voiceStates = {};
    const guildsCache = new Map();

    const client = {
        accountIndex: 1,
        user: { id: userId, tag: 'self#0001' },
        ws,
        lavalink,
        queueManager,
        lavalinkVoiceStates: voiceStates,
        guilds: { cache: guildsCache },
        _muteState: {},
        _deafState: {},
        _sentPayloads: sentPayloads,
        _destroyCalls: destroyCalls,
        _updateCalls: updateCalls,
    };

    return { client, ws, lavalink, queueManager, voiceStates, guildsCache };
}

function addGuild(guildsCache, { id, name = `Guild ${id}`, channels = [], meVoice = null } = {}) {
    const channelMap = new Map();
    for (const ch of channels) {
        channelMap.set(ch.id, ch);
    }
    const guild = {
        id,
        name,
        shardId: 0,
        iconURL: () => null,
        channels: { cache: channelMap },
        me: meVoice ? { voice: meVoice } : { voice: { channelId: null, channel: null } },
    };
    guildsCache.set(id, guild);
    return guild;
}

function mountRoutes(registerFn, ctx = {}) {
    const gets = new Map();
    const posts = new Map();
    const app = {
        use() {},
        get(path, handler) { gets.set(path, handler); },
        post(path, handler) { posts.set(path, handler); },
    };
    registerFn(app, ctx);
    return { gets, posts };
}

function mockRes() {
    const res = { statusCode: 200, body: null };
    res.status = (code) => { res.statusCode = code; return res; };
    res.json = (body) => { res.body = body; return res; };
    return res;
}

// ── 1. lavalinkEvents isolation & reliability ────────────────────────────────

test('lavalinkEvents ignores VOICE_STATE_UPDATE from user PC/HP (different session_id)', () => {
    const { client, ws, queueManager, voiceStates } = makeMockClient({ botSessionId: 'bot-session-123' });
    attachLavalinkHandlers(client, { index: 1, clientQueue: queueManager, voiceStates });

    // Packet from user's PC client in guild-pc (different session_id)
    ws.emit('VOICE_STATE_UPDATE', {
        user_id: 'user-self',
        guild_id: 'guild-pc',
        channel_id: 'vc-pc',
        session_id: 'pc-session-999',
        self_mute: true,
        self_deaf: true,
    });

    assert.equal(voiceStates['guild-pc'], undefined, 'PC VOICE_STATE_UPDATE must not populate lavalinkVoiceStates');
    assert.equal(client._muteState['guild-pc'], undefined, 'PC VOICE_STATE_UPDATE must not pollute _muteState');
    assert.equal(client._deafState['guild-pc'], undefined, 'PC VOICE_STATE_UPDATE must not pollute _deafState');

    // Packet from bot's own gateway session IS accepted
    ws.emit('VOICE_STATE_UPDATE', {
        user_id: 'user-self',
        guild_id: 'guild-bot',
        channel_id: 'vc-bot',
        session_id: 'bot-session-123',
        self_mute: false,
        self_deaf: true,
    });

    assert.equal(voiceStates['guild-bot']?.channelId, 'vc-bot');
    assert.equal(voiceStates['guild-bot']?.sessionId, 'bot-session-123');
    assert.equal(client._muteState['guild-bot'], false);
    assert.equal(client._deafState['guild-bot'], true);
});

test('lavalinkEvents does not overwrite voiceStates when Recorder or Stream owns the guild', () => {
    const { client, ws, queueManager, voiceStates } = makeMockClient({ botSessionId: 'bot-session-123' });
    attachLavalinkHandlers(client, { index: 1, clientQueue: queueManager, voiceStates });

    voiceOwnership.claim(client, 'guild-rec', 'recorder', 'vc-rec');
    voiceOwnership.claim(client, 'guild-stream', 'stream', 'vc-stream');

    ws.emit('VOICE_STATE_UPDATE', {
        user_id: 'user-self',
        guild_id: 'guild-rec',
        channel_id: 'vc-rec',
        session_id: 'bot-session-123',
        self_mute: false,
        self_deaf: false,
    });
    ws.emit('VOICE_SERVER_UPDATE', {
        guild_id: 'guild-rec',
        token: 'rec-token',
        endpoint: 'rec.discord.media',
    });
    ws.emit('VOICE_STATE_UPDATE', {
        user_id: 'user-self',
        guild_id: 'guild-stream',
        channel_id: 'vc-stream',
        session_id: 'bot-session-123',
    });
    ws.emit('VOICE_SERVER_UPDATE', {
        guild_id: 'guild-stream',
        token: 'stream-token',
        endpoint: 'stream.discord.media',
    });

    assert.equal(voiceStates['guild-rec'], undefined, 'Recorder guild must not be written to lavalinkVoiceStates');
    assert.equal(voiceStates['guild-stream'], undefined, 'Stream guild must not be written to lavalinkVoiceStates');
    assert.equal(voiceOwnership.getOwner(client, 'guild-rec'), 'recorder');
    assert.equal(voiceOwnership.getOwner(client, 'guild-stream'), 'stream');
});

test('lavalinkEvents cleans up voiceStates, mute/deaf, ownership, queue and destroys player on bot disconnect (!channel_id)', () => {
    const { client, ws, queueManager, voiceStates } = makeMockClient({ botSessionId: 'bot-session-123' });
    attachLavalinkHandlers(client, { index: 1, clientQueue: queueManager, voiceStates });

    voiceOwnership.claim(client, 'guild-1', 'music', 'vc-1');
    voiceStates['guild-1'] = { sessionId: 'bot-session-123', channelId: 'vc-1', token: 'tok', endpoint: 'ep' };
    client._muteState['guild-1'] = true;
    client._deafState['guild-1'] = true;
    const q = queueManager.create('guild-1');
    queueManager.setNowPlaying('guild-1', makeTrack('1'));
    assert.ok(q.nowPlaying);

    // Bot kicked/disconnected from VC
    ws.emit('VOICE_STATE_UPDATE', {
        user_id: 'user-self',
        guild_id: 'guild-1',
        channel_id: null,
        session_id: 'bot-session-123',
    });

    assert.equal(voiceStates['guild-1'], undefined);
    assert.equal(client._muteState['guild-1'], undefined);
    assert.equal(client._deafState['guild-1'], undefined);
    assert.equal(voiceOwnership.getOwner(client, 'guild-1'), null);
    assert.equal(queueManager.get('guild-1'), undefined);
    assert.deepEqual(client._destroyCalls, ['guild-1']);
});

test('lavalinkEvents cleans up on WebSocketClosedEvent (4014) and advances on TrackExceptionEvent/TrackStuckEvent without double-skip', async () => {
    const { client, lavalink, queueManager, voiceStates } = makeMockClient();
    attachLavalinkHandlers(client, { index: 1, clientQueue: queueManager, voiceStates });

    // Setup guild-ex with 2 songs
    voiceOwnership.claim(client, 'guild-ex', 'music', 'vc-1');
    voiceStates['guild-ex'] = { sessionId: 's1', channelId: 'vc-1', token: 't1', endpoint: 'ep1' };
    queueManager.create('guild-ex');
    const t1 = makeTrack('1', 'Bad Song');
    const t2 = makeTrack('2', 'Next Good Song');
    const t3 = makeTrack('3', 'Third Song');
    queueManager.setNowPlaying('guild-ex', t1);
    queueManager.addSong('guild-ex', t2);
    queueManager.addSong('guild-ex', t3);

    // Emit TrackExceptionEvent for t1 -> should advance to t2
    lavalink.emit('event', {
        type: 'TrackExceptionEvent',
        guildId: 'guild-ex',
        track: t1,
        exception: { message: 'Stream failed', severity: 'COMMON' },
    });
    await new Promise(r => setImmediate(r));

    assert.equal(queueManager.get('guild-ex')?.nowPlaying?.encoded, 'enc-2');
    assert.equal(client._updateCalls.length, 1);

    // Subsequent TrackEndEvent (loadFailed) for t1 must NOT double-skip t2!
    lavalink.emit('event', {
        type: 'TrackEndEvent',
        guildId: 'guild-ex',
        track: t1,
        reason: 'loadFailed',
    });
    await new Promise(r => setImmediate(r));

    assert.equal(queueManager.get('guild-ex')?.nowPlaying?.encoded, 'enc-2', 'Must not double-skip t2');
    assert.equal(client._updateCalls.length, 1);

    // Emit TrackStuckEvent for t2 -> should advance to t3
    lavalink.emit('event', {
        type: 'TrackStuckEvent',
        guildId: 'guild-ex',
        track: t2,
        thresholdMs: 10000,
    });
    await new Promise(r => setImmediate(r));

    assert.equal(queueManager.get('guild-ex')?.nowPlaying?.encoded, 'enc-3');
    assert.equal(client._updateCalls.length, 2);

    // Emit WebSocketClosedEvent 4014 -> should clean up queue, ownership, voiceStates
    lavalink.emit('event', {
        type: 'WebSocketClosedEvent',
        guildId: 'guild-ex',
        code: 4014,
        reason: 'Disconnected',
        byRemote: true,
    });
    await new Promise(r => setImmediate(r));

    assert.equal(voiceStates['guild-ex'], undefined);
    assert.equal(voiceOwnership.getOwner(client, 'guild-ex'), null);
    assert.equal(queueManager.get('guild-ex'), undefined);
    assert.ok(client._destroyCalls.includes('guild-ex'));
});

// ── 2. /api/music/status & /api/live-summary isolation ──────────────────────

test('GET /api/music/status and GET /api/live-summary do NOT report PC/HP guild.me.voice as Music connected', () => {
    const { client, guildsCache } = makeMockClient();
    // User is in a VC on their PC in Server 1 -> Discord populates guild.me.voice
    addGuild(guildsCache, {
        id: 'guild-pc',
        name: 'PC Server',
        channels: [{ id: 'vc-pc', name: 'PC Lounge', type: 'GUILD_VOICE' }],
        meVoice: {
            channelId: 'vc-pc',
            channel: { id: 'vc-pc', name: 'PC Lounge' },
            selfMute: true,
            selfDeaf: false,
        },
    });

    const { gets: musicGets } = mountRoutes(musicRoutes);
    const { gets: homeGets } = mountRoutes(homeRoutes);

    const statusRes = mockRes();
    musicGets.get('/api/music/status')({ client }, statusRes);
    assert.equal(statusRes.body.isConnectedToVoice, false, '/api/music/status must NOT report PC VC');
    assert.equal(statusRes.body.activeGuildId, undefined);
    assert.equal(statusRes.body.isPlaying, false);

    const summaryRes = mockRes();
    homeGets.get('/api/live-summary')({ client, accountIndex: 0 }, summaryRes);
    assert.equal(summaryRes.body.music.isConnectedToVoice, false, '/api/live-summary must NOT report PC VC');
    assert.equal(summaryRes.body.music.activeGuildId, null);
    assert.equal(summaryRes.body.music.isPlaying, false);
});

test('GET /api/music/status clears stale ghost queue without voiceState/ownership and reports Music-owned guild channelName from channels.cache', () => {
    const { client, guildsCache, queueManager } = makeMockClient();
    addGuild(guildsCache, {
        id: 'guild-ghost',
        name: 'Ghost Server',
        channels: [{ id: 'vc-ghost', name: 'Ghost VC', type: 'GUILD_VOICE' }],
    });
    addGuild(guildsCache, {
        id: 'guild-music',
        name: 'Music Server',
        channels: [{ id: 'vc-music', name: 'Music Stage', type: 'GUILD_VOICE' }],
    });

    // Ghost queue: nowPlaying set, but no lavalinkVoiceStates and not owned by music
    queueManager.create('guild-ghost');
    queueManager.setNowPlaying('guild-ghost', makeTrack('ghost'));

    // Music actually owns guild-music (idle)
    voiceOwnership.claim(client, 'guild-music', 'music', 'vc-music');
    client.lavalinkVoiceStates['guild-music'] = { channelId: 'vc-music', sessionId: 's1', token: 't', endpoint: 'ep' };

    const { gets: musicGets } = mountRoutes(musicRoutes);
    const statusRes = mockRes();
    musicGets.get('/api/music/status')({ client }, statusRes);

    assert.equal(queueManager.get('guild-ghost'), undefined, 'Stale ghost queue must be cleared');
    assert.equal(statusRes.body.isConnectedToVoice, true);
    assert.equal(statusRes.body.activeGuildId, 'guild-music');
    assert.equal(statusRes.body.channelName, 'Music Stage');
    assert.equal(statusRes.body.isPlaying, false);

    // live-summary also reports Music-owned guild with channelName from channels.cache
    const { gets: homeGets } = mountRoutes(homeRoutes);
    const summaryRes = mockRes();
    homeGets.get('/api/live-summary')({ client, accountIndex: 0 }, summaryRes);
    assert.equal(summaryRes.body.music.isConnectedToVoice, true);
    assert.equal(summaryRes.body.music.activeGuildId, 'guild-music');
    assert.equal(summaryRes.body.music.channelName, 'Music Stage');
});

// ── 3. /api/music/loop normalization ────────────────────────────────────────

test('POST /api/music/loop accepts "none" and sets loop to "off"', async () => {
    const { client, queueManager } = makeMockClient();
    const q = queueManager.create('guild-1');
    q.loop = 'track';

    const { posts } = mountRoutes(musicRoutes);
    const res = mockRes();
    await posts.get('/api/music/loop')({ client, body: { guildId: 'guild-1', mode: 'none' } }, res);

    assert.equal(res.body.success, true);
    assert.equal(res.body.loop, 'off');
    assert.equal(q.loop, 'off');
});

// ── 4. /api/music/leave, /api/music/stop, /api/music/mute, /api/music/deaf ──

test('POST /api/music/leave requires guildId and does NOT send OP 4 when Music does not own the guild', async () => {
    const { client, guildsCache } = makeMockClient();
    addGuild(guildsCache, {
        id: 'guild-pc',
        name: 'PC Server',
        meVoice: { channelId: 'vc-pc', channel: { id: 'vc-pc', name: 'PC Lounge' } },
    });
    // Also test a guild owned by Recorder
    addGuild(guildsCache, { id: 'guild-rec', name: 'Rec Server' });
    voiceOwnership.claim(client, 'guild-rec', 'recorder', 'vc-rec');

    const { posts } = mountRoutes(musicRoutes);

    // Missing guildId -> 400
    const resMissing = mockRes();
    await posts.get('/api/music/leave')({ client, body: {} }, resMissing);
    assert.equal(resMissing.statusCode, 400);
    assert.equal(resMissing.body.success, false);

    // PC guild (Music doesn't own) -> must NOT send OP 4
    const resPc = mockRes();
    await posts.get('/api/music/leave')({ client, body: { guildId: 'guild-pc' } }, resPc);
    assert.equal(resPc.body.success, true);
    assert.equal(client._sentPayloads.length, 0, 'Must NOT send OP 4 disconnect to PC guild');

    // Recorder guild -> must NOT send OP 4 and must NOT release recorder ownership
    const resRec = mockRes();
    await posts.get('/api/music/leave')({ client, body: { guildId: 'guild-rec' } }, resRec);
    assert.equal(resRec.body.success, true);
    assert.equal(client._sentPayloads.length, 0, 'Must NOT send OP 4 disconnect to Recorder guild');
    assert.equal(voiceOwnership.getOwner(client, 'guild-rec'), 'recorder');

    // Music-owned guild -> DOES send OP 4 channel_id: null and releases ownership
    addGuild(guildsCache, { id: 'guild-m', name: 'Music Server' });
    voiceOwnership.claim(client, 'guild-m', 'music', 'vc-m');
    client.lavalinkVoiceStates['guild-m'] = { channelId: 'vc-m', sessionId: 's', token: 't', endpoint: 'e' };

    const resM = mockRes();
    await posts.get('/api/music/leave')({ client, body: { guildId: 'guild-m' } }, resM);
    assert.equal(resM.body.success, true);
    assert.equal(client._sentPayloads.length, 1);
    assert.equal(client._sentPayloads[0].op, 4);
    assert.equal(client._sentPayloads[0].d.guild_id, 'guild-m');
    assert.equal(client._sentPayloads[0].d.channel_id, null);
    assert.equal(voiceOwnership.getOwner(client, 'guild-m'), null);
    assert.equal(client.lavalinkVoiceStates['guild-m'], undefined);
});

test('POST /api/music/mute and /api/music/deaf refuse when only guild.me.voice (PC/HP) exists', async () => {
    const { client, guildsCache } = makeMockClient();
    addGuild(guildsCache, {
        id: 'guild-pc',
        name: 'PC Server',
        meVoice: { channelId: 'vc-pc', channel: { id: 'vc-pc', name: 'PC Lounge' } },
    });

    const { posts } = mountRoutes(musicRoutes);

    const muteRes = mockRes();
    await posts.get('/api/music/mute')({ client, body: { guildId: 'guild-pc' } }, muteRes);
    assert.equal(muteRes.statusCode, 400);
    assert.equal(muteRes.body.success, false);

    const deafRes = mockRes();
    await posts.get('/api/music/deaf')({ client, body: { guildId: 'guild-pc' } }, deafRes);
    assert.equal(deafRes.statusCode, 400);
    assert.equal(deafRes.body.success, false);
    assert.equal(client._sentPayloads.length, 0);
});

test('POST /api/music/stop disconnects cleanly when connected idle', async () => {
    const { client, guildsCache } = makeMockClient();
    addGuild(guildsCache, { id: 'guild-idle', name: 'Idle Music' });
    voiceOwnership.claim(client, 'guild-idle', 'music', 'vc-idle');
    client.lavalinkVoiceStates['guild-idle'] = { channelId: 'vc-idle', sessionId: 's', token: 't', endpoint: 'e' };

    const { posts } = mountRoutes(musicRoutes);
    const res = mockRes();
    await posts.get('/api/music/stop')({ client, body: {} }, res);

    assert.equal(res.body.success, true);
    assert.equal(voiceOwnership.getOwner(client, 'guild-idle'), null);
    assert.equal(client.lavalinkVoiceStates['guild-idle'], undefined);
    assert.equal(client._sentPayloads.length, 1);
    assert.equal(client._sentPayloads[0].d.channel_id, null);
});

// ── 5. playLogic rollback & commands/left.js isolation ──────────────────────

test('playLogic rolls back queue.nowPlaying if lavalink.updatePlayer throws', async () => {
    const { client, queueManager } = makeMockClient();
    client.lavalinkVoiceStates['guild-1'] = { channelId: 'vc-1', sessionId: 's1', token: 't1', endpoint: 'ep1' };
    client.lavalink.loadTracks = async () => ({ loadType: 'track', data: makeTrack('fail', 'Broken Track') });
    client.lavalink.updatePlayer = async () => { throw new Error('Lavalink 500'); };

    const result = await playCmd.playLogic(client, 'guild-1', 'broken song');
    assert.equal(result.success, false);
    assert.match(result.reason, /Lavalink 500/);
    const q = queueManager.get('guild-1');
    assert.ok(!q || !q.nowPlaying, 'nowPlaying must be rolled back when updatePlayer throws');
});

test('commands/left.js does not send OP 4 when bot does not own voice in that guild', async () => {
    const { client, guildsCache } = makeMockClient();
    addGuild(guildsCache, {
        id: 'guild-pc',
        name: 'PC Server',
        meVoice: { channelId: 'vc-pc', channel: { id: 'vc-pc', name: 'PC Lounge' } },
    });

    const replies = [];
    const message = {
        guild: { id: 'guild-pc', shardId: 0 },
        reply: async (txt) => { replies.push(txt); },
    };

    await leftCmd.execute(message, [], client);
    assert.equal(client._sentPayloads.length, 0, '!left must NOT send OP 4 when bot does not own voice');
    assert.ok(replies.length > 0);
});
