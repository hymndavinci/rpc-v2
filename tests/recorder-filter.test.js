const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const recService = require('../commands/recService');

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

