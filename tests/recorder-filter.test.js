const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const recService = require('../commands/recService');
const voiceOwnership = require('../utils/voiceOwnership');
const { sweepClient } = require('../utils/cacheCleaner');

const CONFIG_PATH = path.join(__dirname, '..', 'data', 'recorder_config.json');

function makeFakeClient(selfId = '100000000000000001') {
    const users = new Map([
        [selfId, { id: selfId, username: 'selfbot', bot: false }],
        ['200000000000000002', { id: '200000000000000002', username: 'alice', globalName: 'Alice', bot: false }],
        ['300000000000000003', { id: '300000000000000003', username: 'jockie', globalName: 'Jockie Music', bot: true }],
        ['400000000000000004', { id: '400000000000000004', username: 'selfmusic', globalName: 'Self Music', bot: false }],
    ]);

    const members = new Map();
    for (const [id, user] of users.entries()) {
        members.set(id, { id, displayName: user.globalName || user.username, user });
    }

    const channel = { id: '900000000000000001', name: 'Lounge', members };
    const guild = {
        id: '800000000000000001',
        name: 'Test Server',
        members: { cache: members },
        channels: { cache: new Map([[channel.id, channel]]) },
        voiceStates: { cache: new Map() },
    };

    return {
        user: { id: selfId },
        users: { cache: users },
        guilds: { cache: new Map([[guild.id, guild]]) },
        _guild: guild,
        _channel: channel,
    };
}

test('recorder filter ignores bots by default and supports manual per-user mute', (t) => {
    const hadFile = fs.existsSync(CONFIG_PATH);
    const originalContent = hadFile ? fs.readFileSync(CONFIG_PATH, 'utf8') : null;
    t.after(() => {
        if (hadFile) fs.writeFileSync(CONFIG_PATH, originalContent, 'utf8');
        else if (fs.existsSync(CONFIG_PATH)) fs.unlinkSync(CONFIG_PATH);
    });

    const client = makeFakeClient('999000000000000001');
    const guild = client._guild;

    // Defaults: ignoreBots=true, mutedUserIds=[]
    const initial = recService.getRecorderFilter(client);
    assert.equal(initial.ignoreBots, true);
    assert.deepEqual(initial.mutedUserIds, []);

    assert.equal(recService.shouldIgnoreUser(client, guild, client.user.id, initial), true);
    assert.equal(recService.shouldIgnoreUser(client, guild, '300000000000000003', initial), true); // music bot
    assert.equal(recService.shouldIgnoreUser(client, guild, '200000000000000002', initial), false); // human

    // Manually mute a non-bot user (e.g. selfbot music player)
    const afterMute = recService.setRecorderFilter(client, {
        toggleMuteUserId: '400000000000000004',
        muted: true,
    });
    assert.deepEqual(afterMute.mutedUserIds, ['400000000000000004']);
    assert.equal(recService.shouldIgnoreUser(client, guild, '400000000000000004', afterMute), true);

    // Turning off ignoreBots allows bot audio unless manually muted
    const botsAllowed = recService.setRecorderFilter(client, { ignoreBots: false });
    assert.equal(botsAllowed.ignoreBots, false);
    assert.equal(recService.shouldIgnoreUser(client, guild, '300000000000000003', botsAllowed), false);
    assert.equal(recService.shouldIgnoreUser(client, guild, '400000000000000004', botsAllowed), true);
});

test('setRecorderFilter destroys active opus stream immediately when user or bot is muted live', (t) => {
    const hadFile = fs.existsSync(CONFIG_PATH);
    const originalContent = hadFile ? fs.readFileSync(CONFIG_PATH, 'utf8') : null;
    const client = makeFakeClient('999000000000000002');
    const key = recService.sessionKey(client, client._guild.id);

    let botDestroyed = false;
    let humanDestroyed = false;
    const botStream = { destroy() { botDestroyed = true; } };
    const humanStream = { destroy() { humanDestroyed = true; } };

    recService.activeSessions.set(key, {
        accountId: client.user.id,
        guildId: client._guild.id,
        active: true,
        filter: { ignoreBots: false, mutedUserIds: [] },
        activeSubscriptions: new Set(['300000000000000003', '200000000000000002']),
        activeStreamsByUser: new Map([
            ['300000000000000003', botStream],
            ['200000000000000002', humanStream],
        ]),
    });

    t.after(() => {
        recService.activeSessions.delete(key);
        if (hadFile) fs.writeFileSync(CONFIG_PATH, originalContent, 'utf8');
        else if (fs.existsSync(CONFIG_PATH)) fs.unlinkSync(CONFIG_PATH);
    });

    recService.setRecorderFilter(client, { ignoreBots: true });
    assert.equal(botDestroyed, true);
    assert.equal(humanDestroyed, false);

    const members = recService.getVoiceChannelMembers(client, client._guild.id, client._channel.id);
    assert.equal(members.length, 3); // self excluded
    // Humans sorted before bots
    assert.equal(members[0].id, '200000000000000002');
    assert.equal(members[0].isBot, false);
    assert.equal(members[0].isMuted, false);
    assert.equal(members[0].isSpeaking, true);
    assert.equal(members[2].id, '300000000000000003');
    assert.equal(members[2].isBot, true);
    assert.equal(members[2].isMutedByBotFilter, true);
    assert.equal(members[2].isMuted, true);
});

test('GET /api/recorder/status does not treat user other-device VC as bot connection', () => {
    const registerRecorderRoutes = require('../dashboard/routes/recorder');
    const handlers = {};
    const fakeApp = {
        get(route, fn) { handlers[`GET ${route}`] = fn; },
        post(route, fn) { handlers[`POST ${route}`] = fn; },
    };
    registerRecorderRoutes(fakeApp, {});

    const selfId = '777000000000000001';
    const otherDeviceGuild = {
        id: '888000000000000001',
        name: 'Server 1 (User PC)',
        iconURL: () => '',
        members: {
            cache: new Map([[selfId, { voice: { channelId: '9991', channel: { name: 'Lobby' } } }]]),
        },
        channels: { cache: new Map() },
        voiceStates: { cache: new Map() },
    };

    const req = {
        client: {
            user: { id: selfId },
            guilds: { cache: new Map([[otherDeviceGuild.id, otherDeviceGuild]]) },
            users: { cache: new Map() },
        },
    };
    let payload = null;
    const res = {
        status() { return this; },
        json(data) { payload = data; },
    };

    handlers['GET /api/recorder/status'](req, res);
    assert.equal(payload.isConnectedToVoice, false);
    assert.equal(payload.activeGuildId, null);
});

test('GET /api/recorder/status skips TTS-owned @discordjs/voice connections but reports Recorder-owned ones', (t) => {
    const voiceModulePath = require.resolve('@discordjs/voice');
    const originalVoiceExports = require(voiceModulePath);
    const VoiceConnectionStatus = originalVoiceExports.VoiceConnectionStatus || {
        Ready: 'ready',
        Destroyed: 'destroyed',
        Disconnected: 'disconnected',
    };

    const selfId = '777000000000000009';
    const ttsGuildId = '888000000000000010';
    const recGuildId = '888000000000000011';
    const ttsChannelId = '999000000000000010';
    const recChannelId = '999000000000000011';

    const fakeConnections = new Map([
        [ttsGuildId, { state: { status: VoiceConnectionStatus.Ready }, joinConfig: { channelId: ttsChannelId } }],
    ]);

    require.cache[voiceModulePath].exports = {
        ...originalVoiceExports,
        VoiceConnectionStatus,
        getVoiceConnections(group) {
            return group === selfId ? fakeConnections : new Map();
        },
    };

    t.after(() => {
        require.cache[voiceModulePath].exports = originalVoiceExports;
    });

    const registerRecorderRoutes = require('../dashboard/routes/recorder');
    const handlers = {};
    const fakeApp = {
        get(route, fn) { handlers[`GET ${route}`] = fn; },
        post(route, fn) { handlers[`POST ${route}`] = fn; },
    };
    registerRecorderRoutes(fakeApp, {});

    const ttsGuild = {
        id: ttsGuildId,
        name: 'TTS Guild',
        iconURL: () => '',
        members: { cache: new Map() },
        channels: { cache: new Map([[ttsChannelId, { id: ttsChannelId, name: 'TTS VC' }]]) },
        voiceStates: { cache: new Map() },
    };
    const recGuild = {
        id: recGuildId,
        name: 'Recorder Guild',
        iconURL: () => '',
        members: { cache: new Map() },
        channels: { cache: new Map([[recChannelId, { id: recChannelId, name: 'Rec VC' }]]) },
        voiceStates: { cache: new Map() },
    };

    const client = {
        user: { id: selfId },
        guilds: { cache: new Map([[ttsGuildId, ttsGuild], [recGuildId, recGuild]]) },
        users: { cache: new Map() },
    };

    voiceOwnership.claim(client, ttsGuildId, 'tts', ttsChannelId);

    let payload = null;
    const res = {
        status() { return this; },
        json(data) { payload = data; },
    };

    // Only TTS connection exists -> recorder status must report disconnected
    handlers['GET /api/recorder/status']({ client }, res);
    assert.equal(payload.isConnectedToVoice, false);
    assert.equal(payload.activeGuildId, null);

    // Add a Recorder-owned connection -> recorder status skips TTS and reports Recorder guild
    fakeConnections.set(recGuildId, {
        state: { status: VoiceConnectionStatus.Ready },
        joinConfig: { channelId: recChannelId },
    });
    voiceOwnership.claim(client, recGuildId, 'recorder', recChannelId);

    handlers['GET /api/recorder/status']({ client }, res);
    assert.equal(payload.isConnectedToVoice, true);
    assert.equal(payload.activeGuildId, recGuildId);
    assert.equal(payload.channelId, recChannelId);
    assert.equal(payload.channelName, 'Rec VC');
});

test('setRecorderFilter re-subscribes currently speaking users when unmuted live', (t) => {
    const hadFile = fs.existsSync(CONFIG_PATH);
    const originalContent = hadFile ? fs.readFileSync(CONFIG_PATH, 'utf8') : null;
    const client = makeFakeClient('999000000000000005');
    const key = recService.sessionKey(client, client._guild.id);

    const resubscribed = [];
    const speakingUsers = new Map([
        ['200000000000000002', Date.now()], // human (already subscribed)
        ['300000000000000003', Date.now()], // bot (ignored initially)
        ['400000000000000004', Date.now()], // manually muted human
    ]);

    const activeSubscriptions = new Set(['200000000000000002']);

    recService.activeSessions.set(key, {
        accountId: client.user.id,
        guildId: client._guild.id,
        active: true,
        filter: { ignoreBots: true, mutedUserIds: ['400000000000000004'] },
        connection: { receiver: { speaking: { users: speakingUsers } } },
        activeSubscriptions,
        activeStreamsByUser: new Map(),
        activeOpusStreams: new Set(),
        onSpeakingStart(uid) {
            resubscribed.push(uid);
            activeSubscriptions.add(uid);
        },
    });

    t.after(() => {
        recService.activeSessions.delete(key);
        if (hadFile) fs.writeFileSync(CONFIG_PATH, originalContent, 'utf8');
        else if (fs.existsSync(CONFIG_PATH)) fs.unlinkSync(CONFIG_PATH);
    });

    // Set initial muted state first
    recService.setRecorderFilter(client, { ignoreBots: true, mutedUserIds: ['400000000000000004'] });
    assert.deepEqual(resubscribed, []);

    // Unmute user 400000000000000004 live -> should re-subscribe immediately
    recService.setRecorderFilter(client, { toggleMuteUserId: '400000000000000004', muted: false });
    assert.deepEqual(resubscribed, ['400000000000000004']);

    // Turn off ignoreBots live -> should re-subscribe currently speaking bot immediately
    recService.setRecorderFilter(client, { ignoreBots: false });
    assert.deepEqual(resubscribed, ['400000000000000004', '300000000000000003']);
});

test('cacheCleaner preserves lavalinkVoiceStates for Music guilds and voice caches for Recorder guilds', () => {
    function makeCollection(entries) {
        const map = new Map(entries);
        map.sweep = function sweep(fn) {
            let count = 0;
            for (const [k, v] of Array.from(this.entries())) {
                if (fn(v, k)) {
                    this.delete(k);
                    count++;
                }
            }
            return count;
        };
        return map;
    }

    const selfId = '100000000000000099';
    const recGuildId = '800000000000000091';
    const musicGuildId = '800000000000000092';
    const idleGuildId = '800000000000000093';
    const otherUserId = '200000000000000099';
    const idleUserId = '200000000000000098';

    const recGuild = {
        id: recGuildId,
        members: {
            cache: makeCollection([
                [selfId, { id: selfId }],
                [otherUserId, { id: otherUserId }],
            ]),
        },
        presences: { cache: makeCollection([['p1', {}]]) },
        voiceStates: {
            cache: makeCollection([
                [selfId, { id: selfId, channelId: 'vc-rec' }],
                [otherUserId, { id: otherUserId, channelId: 'vc-rec' }],
            ]),
        },
    };

    const idleGuild = {
        id: idleGuildId,
        members: {
            cache: makeCollection([
                [selfId, { id: selfId }],
                [idleUserId, { id: idleUserId }],
            ]),
        },
        presences: { cache: makeCollection() },
        voiceStates: {
            cache: makeCollection([
                [idleUserId, { id: idleUserId, channelId: 'vc-idle' }],
            ]),
        },
    };

    const staleTs = Date.now() - 45 * 60 * 1000; // 45 mins ago (> 30m limit)
    const client = {
        user: { id: selfId },
        guilds: { cache: makeCollection([[recGuildId, recGuild], [idleGuildId, idleGuild]]) },
        channels: { cache: makeCollection() },
        users: {
            cache: makeCollection([
                [selfId, { id: selfId }],
                [otherUserId, { id: otherUserId }],
                [idleUserId, { id: idleUserId }],
            ]),
        },
        queueManager: { getAll: () => new Map() },
        lavalinkVoiceStates: {
            [musicGuildId]: { token: 't1', endpoint: 'e1', updatedAt: staleTs },
            [idleGuildId]: { token: 't2', endpoint: 'e2', updatedAt: staleTs },
        },
    };

    voiceOwnership.claim(client, recGuildId, 'recorder', 'vc-rec');
    voiceOwnership.claim(client, musicGuildId, 'music', 'vc-music');

    sweepClient(client, 1, { aggressive: true });

    // Recorder-owned guild keeps members, voiceStates, and user cache entries
    assert.equal(recGuild.members.cache.has(otherUserId), true);
    assert.equal(recGuild.voiceStates.cache.has(otherUserId), true);
    assert.equal(client.users.cache.has(otherUserId), true);
    // Presence cache is still cleared
    assert.equal(recGuild.presences.cache.size, 0);

    // Idle guild gets swept normally
    assert.equal(idleGuild.members.cache.has(idleUserId), false);
    assert.equal(idleGuild.voiceStates.cache.has(idleUserId), false);
    assert.equal(client.users.cache.has(idleUserId), false);

    // Music-owned guild preserves lavalinkVoiceStates even past 30-min idle threshold
    assert.ok(client.lavalinkVoiceStates[musicGuildId]);
    // Unowned idle guild's stale lavalinkVoiceStates gets cleaned up
    assert.equal(client.lavalinkVoiceStates[idleGuildId], undefined);
});

test('isUserBot and getVoiceChannelMembers retain bot/user info after cache eviction', () => {
    const client = makeFakeClient('999000000000000008');
    const guild = client._guild;
    const botId = '300000000000000003';

    // First call sees cached user and memoizes it
    assert.equal(recService.isUserBot(client, guild, botId), true);
    const beforeEvict = recService.getVoiceChannelMembers(client, guild.id, client._channel.id);
    assert.equal(beforeEvict.find(m => m.id === botId)?.displayName, 'Jockie Music');

    // Simulate LOW_MEMORY_MODE cache sweep clearing member & user caches while voiceState remains
    guild.members.cache.clear();
    client.users.cache.clear();
    guild.voiceStates.cache.set(botId, { id: botId, channelId: client._channel.id, member: null });

    // Bot flag and display info remain accurate via per-client memoization
    assert.equal(recService.isUserBot(client, guild, botId), true);
    const afterEvict = recService.getVoiceChannelMembers(client, guild.id, client._channel.id);
    const botEntry = afterEvict.find(m => m.id === botId);
    assert.ok(botEntry);
    assert.equal(botEntry.isBot, true);
    assert.equal(botEntry.displayName, 'Jockie Music');
    assert.equal(botEntry.username, 'jockie');
});

test('POST /api/recorder/mute toggles selfMute (keeping selfDeaf false) and GET /api/recorder/status reports isMuted', (t) => {
    const voice = require('@discordjs/voice');
    const registerRecorderRoutes = require('../dashboard/routes/recorder');
    const handlers = {};
    const fakeApp = {
        get(route, fn) { handlers[`GET ${route}`] = fn; },
        post(route, fn) { handlers[`POST ${route}`] = fn; },
    };
    registerRecorderRoutes(fakeApp, {});

    const selfId = '777000000000000077';
    const guildId = '888000000000000077';
    const channelId = '999000000000000077';

    const fakeAdapter = { sendPayload: () => true, destroy: () => {} };
    const conn = voice.joinVoiceChannel({
        channelId,
        guildId,
        group: selfId,
        adapterCreator: () => fakeAdapter,
        selfDeaf: false,
        selfMute: false,
    });
    const rejoinCalls = [];
    const origRejoin = conn.rejoin.bind(conn);
    conn.rejoin = (cfg) => {
        rejoinCalls.push(cfg);
        return origRejoin(cfg);
    };

    t.after(() => {
        try { conn.destroy(); } catch (_) {}
    });

    const fakeGuild = {
        id: guildId,
        name: 'Mute Test Server',
        iconURL: () => '',
        members: { cache: new Map() },
        channels: { cache: new Map([[channelId, { id: channelId, name: 'Voice 1' }]]) },
        voiceStates: { cache: new Map() },
    };
    const reqBase = {
        client: {
            user: { id: selfId },
            guilds: { cache: new Map([[guildId, fakeGuild]]) },
            users: { cache: new Map() },
        },
    };

    const callRoute = (methodKey, body = {}) => {
        let statusCode = 200;
        let payload = null;
        const res = {
            status(code) { statusCode = code; return this; },
            json(data) { payload = data; },
        };
        handlers[methodKey]({ ...reqBase, body }, res);
        return { statusCode, payload };
    };

    // Initial status: connected, not muted
    let st = callRoute('GET /api/recorder/status');
    assert.equal(st.payload.isConnectedToVoice, true);
    assert.equal(st.payload.isMuted, false);

    // Toggle mute ON
    let res = callRoute('POST /api/recorder/mute', { guildId });
    assert.equal(res.statusCode, 200);
    assert.equal(res.payload.success, true);
    assert.equal(res.payload.isMuted, true);
    assert.deepEqual(rejoinCalls[0], { selfMute: true, selfDeaf: false });

    st = callRoute('GET /api/recorder/status');
    assert.equal(st.payload.isMuted, true);

    // Toggle mute OFF
    res = callRoute('POST /api/recorder/mute', { guildId });
    assert.equal(res.statusCode, 200);
    assert.equal(res.payload.isMuted, false);
    assert.deepEqual(rejoinCalls[1], { selfMute: false, selfDeaf: false });

    st = callRoute('GET /api/recorder/status');
    assert.equal(st.payload.isMuted, false);
});


