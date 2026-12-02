'use strict';

require('./helpers/env');
require('./helpers/stubs');

const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { EventEmitter } = require('node:events');

const {
    manager,
    PRESETS,
    DEFAULT_VIDEO_REL,
    buildFfmpegArgs,
    buildMinimalFfmpegEnv,
    normalizeAccountConfig,
    validateCustomInput,
    patchStreamerInstance,
    cleanupConflictingVoiceModules,
} = require('../streaming/manager');
const streamRoutes = require('../dashboard/stream.routes');
const voiceOwnership = require('../utils/voiceOwnership');
const ttsCommand = require('../commands/tts');

function hasPair(args, flag, value) {
    for (let i = 0; i < args.length - 1; i++) {
        if (args[i] === flag && args[i + 1] === value) return true;
    }
    return false;
}

function mountStreamRoutes() {
    const gets = new Map();
    const posts = new Map();
    const deletes = new Map();
    const app = {
        get(route, handler) { gets.set(route, handler); },
        post(route, handler) { posts.set(route, handler); },
        delete(route, handler) { deletes.set(route, handler); },
    };
    streamRoutes(app, {});
    return { gets, posts, deletes };
}

function mockRes() {
    const res = { statusCode: 200, body: null };
    res.status = (code) => { res.statusCode = code; return res; };
    res.json = (body) => { res.body = body; return res; };
    return res;
}

function makeMockClient() {
    const channels = new Map([
        ['111111111111111111', { id: '111111111111111111', name: 'general', type: 'GUILD_TEXT', position: 0 }],
        ['222222222222222222', { id: '222222222222222222', name: 'Lounge', type: 'GUILD_VOICE', position: 3 }],
        ['333333333333333333', { id: '333333333333333333', name: 'Stage Hall', type: 'GUILD_STAGE_VOICE', position: 1 }],
        ['444444444444444444', { id: '444444444444444444', name: 'AFK VC', type: 'GUILD_VOICE', position: 2 }],
    ]);

    const guilds = new Map([
        ['900000000000000002', {
            id: '900000000000000002',
            name: 'Zeta Server',
            iconURL: () => 'https://cdn.discordapp.com/icons/zeta.png',
            channels: { cache: channels },
        }],
        ['900000000000000001', {
            id: '900000000000000001',
            name: 'Alpha Server',
            iconURL: () => null,
            channels: { cache: new Map() },
        }],
    ]);

    return {
        user: { id: '123456789012345678', username: 'tester' },
        lavalink: null, // explicitly verify routes do not require Lavalink
        guilds: { cache: guilds },
    };
}

// ── normalizeAccountConfig ───────────────────────────────────────────────────

test('normalizeAccountConfig: defaults when input is empty or omitted', () => {
    const cfg = normalizeAccountConfig();
    assert.deepEqual(cfg, {
        guildId: '',
        channelId: '',
        preset: 'ultra-light',
        streamType: 'go-live',
        color: '0x11111b',
        customInput: '',
        autoReconnect: true,
        autoStart: false,
        totalStreamMs: 0,
        lastStartedAt: null,
    });
});

test('normalizeAccountConfig: rejects invalid snowflakes and keeps valid ones', () => {
    const invalid = normalizeAccountConfig({
        guildId: 'not-a-snowflake',
        channelId: '12345',
    });
    assert.equal(invalid.guildId, '');
    assert.equal(invalid.channelId, '');

    const valid = normalizeAccountConfig({
        guildId: ' 900000000000000001 ',
        channelId: '222222222222222222',
    });
    assert.equal(valid.guildId, '900000000000000001');
    assert.equal(valid.channelId, '222222222222222222');
});

test('normalizeAccountConfig: normalizes hex color and falls back on invalid values', () => {
    assert.equal(normalizeAccountConfig({ color: '#AABBCC' }).color, '0xaabbcc');
    assert.equal(normalizeAccountConfig({ color: '0x12EF34' }).color, '0x12ef34');
    assert.equal(normalizeAccountConfig({ color: 'ff00aa' }).color, '0xff00aa');
    assert.equal(normalizeAccountConfig({ color: '#fff' }).color, '0x11111b');
    assert.equal(normalizeAccountConfig({ color: 'red' }).color, '0x11111b');
});

test('normalizeAccountConfig: validates preset with fallback to ultra-light', () => {
    assert.equal(normalizeAccountConfig({ preset: 'low' }).preset, 'low');
    assert.equal(normalizeAccountConfig({ preset: 'STANDARD' }).preset, 'standard');
    assert.equal(normalizeAccountConfig({ preset: 'ultra-4k' }).preset, 'ultra-light');
    assert.equal(normalizeAccountConfig({ preset: '' }).preset, 'ultra-light');
});

test('normalizeAccountConfig: validates streamType', () => {
    assert.equal(normalizeAccountConfig({ streamType: 'camera' }).streamType, 'camera');
    assert.equal(normalizeAccountConfig({ streamType: 'go-live' }).streamType, 'go-live');
    assert.equal(normalizeAccountConfig({ streamType: 'screen-share' }).streamType, 'go-live');
});

// ── buildFfmpegArgs ──────────────────────────────────────────────────────────

test('buildFfmpegArgs: default color lavfi mode emits expected flags', () => {
    const cfg = normalizeAccountConfig({ preset: 'ultra-light', color: '#1e1e2e' });
    const args = buildFfmpegArgs(cfg);

    assert.ok(hasPair(args, '-f', 'lavfi'), 'missing -f lavfi');
    assert.ok(
        hasPair(args, '-i', 'color=c=0x1e1e2e:s=320x180:r=2'),
        `unexpected lavfi input in args: ${args.join(' ')}`
    );
    assert.ok(hasPair(args, '-c:v', 'libx264'), 'missing -c:v libx264');
    assert.ok(hasPair(args, '-bf', '0'), 'missing -bf 0');
    assert.ok(hasPair(args, '-f', 'nut'), 'missing -f nut');
    assert.equal(args[args.length - 1], 'pipe:1');
});

test('buildFfmpegArgs: local video mode emits stream_loop, protocol_whitelist, and video filter', () => {
    const cfg = normalizeAccountConfig({
        preset: 'standard',
        customInput: DEFAULT_VIDEO_REL,
    });
    const args = buildFfmpegArgs(cfg);

    assert.ok(!args.includes('lavfi'), 'local video mode should not use lavfi');
    assert.ok(hasPair(args, '-protocol_whitelist', 'file,pipe'), 'missing -protocol_whitelist file,pipe');
    assert.ok(hasPair(args, '-stream_loop', '-1'), 'missing -stream_loop -1');
    const expectedAbs = path.resolve(__dirname, '..', DEFAULT_VIDEO_REL);
    assert.ok(hasPair(args, '-i', expectedAbs), `missing -i local video (${expectedAbs})`);
    assert.ok(
        hasPair(
            args,
            '-vf',
            'scale=640:360:force_original_aspect_ratio=decrease,pad=640:360:(ow-iw)/2:(oh-ih)/2,fps=15'
        ),
        'missing expected -vf scale/pad/fps filter'
    );
    assert.ok(hasPair(args, '-c:v', 'libx264'), 'missing -c:v libx264');
    assert.ok(hasPair(args, '-bf', '0'), 'missing -bf 0');
    assert.ok(hasPair(args, '-f', 'nut'), 'missing -f nut');
    assert.equal(args[args.length - 1], 'pipe:1');
});

// ── manager.getStatus ────────────────────────────────────────────────────────

test('manager.getStatus returns expected shape without Discord login or native addons', () => {
    const status = manager.getStatus(99);

    assert.equal(status.status, 'idle');
    assert.equal(status.isRunning, false);
    assert.equal(typeof status.guildId, 'string');
    assert.equal(typeof status.channelId, 'string');
    assert.equal(typeof status.guildName, 'string');
    assert.equal(typeof status.channelName, 'string');
    assert.equal(status.startedAt, null);
    assert.equal(status.sessionElapsedMs, 0);
    assert.equal(typeof status.totalStreamMs, 'number');
    assert.equal(status.reconnectCount, 0);
    assert.equal(status.lastError, null);
    assert.equal(typeof status.ffmpegAvailable, 'boolean');
    assert.ok(status.ffmpegPath === null || typeof status.ffmpegPath === 'string');
    assert.equal(typeof status.config, 'object');
    assert.equal(status.config.preset, 'ultra-light');
    assert.ok(Array.isArray(status.presets));
    assert.equal(status.presets.length, Object.keys(PRESETS).length);
    assert.ok(Array.isArray(status.logs));
});

test('validateCustomInput allows only empty, default video, or safe data/stream-videos/<file> and rejects URLs/traversal', () => {
    assert.equal(validateCustomInput('').ok, true);
    assert.equal(validateCustomInput(DEFAULT_VIDEO_REL).ok, true);
    assert.equal(validateCustomInput('data/stream-videos/clip.mp4').ok, true);

    for (const bad of [
        'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        'https://example.com/video.mp4',
        'rtsp://127.0.0.1:8554/live',
        'rtmp://127.0.0.1/app/key',
        'file:///etc/passwd',
        'concat:/etc/passwd',
        '/etc/passwd',
        '../.env',
        'data/stream-videos/../.env',
        'data/stream-videos/sub/clip.mp4',
        'assets/loop.mp4',
    ]) {
        assert.equal(validateCustomInput(bad).ok, false, `expected reject for: ${bad}`);
    }
});

test('buildMinimalFfmpegEnv excludes secrets from process.env', () => {
    const env = buildMinimalFfmpegEnv();
    assert.equal(env.TOKEN_1, undefined);
    assert.equal(env.WORKER_SECRET, undefined);
    assert.equal(env.APP_PASS, undefined);
});

test('stream.routes rejects Stream URL and traversal customInput with HTTP 400', async () => {
    const { posts } = mountStreamRoutes();
    const client = makeMockClient();

    for (const route of ['/api/stream/config', '/api/stream/start']) {
        for (const badInput of ['https://youtu.be/dQw4w9WgXcQ', 'rtsp://127.0.0.1/live', '../.env']) {
            const res = mockRes();
            await posts.get(route)({ client, accountIndex: 0, body: { customInput: badInput } }, res);
            assert.equal(res.statusCode, 400, `${route} should reject ${badInput}`);
            assert.equal(res.body.success, false);
        }
    }
});

// ── dashboard/stream.routes.js ───────────────────────────────────────────────

test('stream.routes guards with 503 when req.client or req.client.user is missing', async () => {
    const { gets, posts } = mountStreamRoutes();

    const expectedGets = ['/api/stream/status', '/api/stream/guilds', '/api/stream/channels/:guildId'];
    const expectedPosts = [
        '/api/stream/config',
        '/api/stream/start',
        '/api/stream/stop',
        '/api/stream/clear-logs',
        '/api/stream/reset-stats',
    ];

    for (const route of expectedGets) {
        assert.ok(gets.has(route), `missing GET ${route}`);
        const res = mockRes();
        await gets.get(route)({ client: null, params: { guildId: '1' } }, res);
        assert.equal(res.statusCode, 503);
        assert.deepEqual(res.body, { success: false, error: 'Waiting for accounts to load...' });
    }

    for (const route of expectedPosts) {
        assert.ok(posts.has(route), `missing POST ${route}`);
        const res = mockRes();
        await posts.get(route)({ client: { user: null }, body: {} }, res);
        assert.equal(res.statusCode, 503);
        assert.deepEqual(res.body, { success: false, error: 'Waiting for accounts to load...' });
    }
});

test('stream.routes GET guilds and channels sort properly and handle 404', () => {
    const { gets } = mountStreamRoutes();
    const client = makeMockClient();

    const guildsRes = mockRes();
    gets.get('/api/stream/guilds')({ client, accountIndex: 0 }, guildsRes);
    assert.equal(guildsRes.statusCode, 200);
    assert.equal(guildsRes.body.success, true);
    assert.deepEqual(guildsRes.body.guilds, [
        { id: '900000000000000001', name: 'Alpha Server', iconUrl: null },
        { id: '900000000000000002', name: 'Zeta Server', iconUrl: 'https://cdn.discordapp.com/icons/zeta.png' },
    ]);

    const chRes = mockRes();
    gets.get('/api/stream/channels/:guildId')(
        { client, accountIndex: 0, params: { guildId: '900000000000000002' } },
        chRes
    );
    assert.equal(chRes.statusCode, 200);
    assert.equal(chRes.body.success, true);
    assert.deepEqual(chRes.body.channels, [
        { id: '444444444444444444', name: 'AFK VC', type: 'GUILD_VOICE' },
        { id: '222222222222222222', name: 'Lounge', type: 'GUILD_VOICE' },
    ]);

    const notFoundRes = mockRes();
    gets.get('/api/stream/channels/:guildId')(
        { client, accountIndex: 0, params: { guildId: '999999999999999999' } },
        notFoundRes
    );
    assert.equal(notFoundRes.statusCode, 404);
    assert.equal(notFoundRes.body.success, false);
});

test('stream.routes POST endpoints forward 1-based account index and handle start errors', async () => {
    const { posts } = mountStreamRoutes();
    const client = makeMockClient();

    const origSave = manager.saveConfig;
    const origStart = manager.start;
    const origStop = manager.stop;
    const origClear = manager.clearLogs;
    const origReset = manager.resetStats;

    const calls = [];
    try {
        manager.saveConfig = (accNum, patch) => {
            calls.push({ fn: 'saveConfig', accNum, patch });
            return normalizeAccountConfig(patch);
        };
        manager.start = async (c, accNum, overrides) => {
            calls.push({ fn: 'start', accNum, overrides, hasClient: c === client });
            if (overrides.preset === 'fail') throw new Error('Invalid stream config');
            return manager.getStatus(accNum, c);
        };
        manager.stop = async (accNum) => {
            calls.push({ fn: 'stop', accNum });
            return manager.getStatus(accNum, client);
        };
        manager.clearLogs = (accNum) => {
            calls.push({ fn: 'clearLogs', accNum });
        };
        manager.resetStats = (accNum) => {
            calls.push({ fn: 'resetStats', accNum });
        };

        // accountIndex 1 -> 1-based account 2; ignores non-whitelisted fields
        const cfgRes = mockRes();
        posts.get('/api/stream/config')(
            {
                client,
                accountIndex: 1,
                body: { preset: 'low', color: '#112233', totalStreamMs: 999999 },
            },
            cfgRes
        );
        assert.equal(cfgRes.body.success, true);
        assert.deepEqual(calls[0], {
            fn: 'saveConfig',
            accNum: 2,
            patch: { preset: 'low', color: '#112233' },
        });

        const startOk = mockRes();
        await posts.get('/api/stream/start')(
            { client, accountIndex: 2, body: { preset: 'low' } },
            startOk
        );
        assert.equal(startOk.statusCode, 200);
        assert.equal(startOk.body.success, true);

        const startFail = mockRes();
        await posts.get('/api/stream/start')(
            { client, accountIndex: 2, body: { preset: 'fail' } },
            startFail
        );
        assert.equal(startFail.statusCode, 400);
        assert.deepEqual(startFail.body, { success: false, error: 'Invalid stream config' });

        const stopRes = mockRes();
        await posts.get('/api/stream/stop')({ client, accountIndex: 2 }, stopRes);
        assert.equal(stopRes.body.success, true);

        const clearRes = mockRes();
        posts.get('/api/stream/clear-logs')({ client, accountIndex: 2 }, clearRes);
        assert.deepEqual(clearRes.body, { success: true });

        const resetRes = mockRes();
        posts.get('/api/stream/reset-stats')({ client, accountIndex: 2 }, resetRes);
        assert.equal(resetRes.body.success, true);
        assert.equal(calls.find((c) => c.fn === 'resetStats').accNum, 3);
    } finally {
        manager.saveConfig = origSave;
        manager.start = origStart;
        manager.stop = origStop;
        manager.clearLogs = origClear;
        manager.resetStats = origReset;
    }
});

// ── voiceOwnership ───────────────────────────────────────────────────────────

test('voiceOwnership: claim, getOwner/getEntry, expectedOwner release, and isBotGatewaySession', () => {
    const shards = new Map([[0, { sessionId: 'bot-shard-session-123' }]]);
    const client = {
        user: { id: '123456789012345678' },
        ws: { shards },
    };

    const entry = voiceOwnership.claim(client, '900000000000000001', 'stream', '222222222222222222');
    assert.equal(entry.owner, 'stream');
    assert.equal(entry.channelId, '222222222222222222');
    assert.equal(voiceOwnership.getOwner(client, '900000000000000001'), 'stream');
    assert.equal(voiceOwnership.getEntry(client, '900000000000000001').channelId, '222222222222222222');

    // Mismatched expectedOwner must NOT release
    assert.equal(voiceOwnership.release(client, '900000000000000001', 'music'), false);
    assert.equal(voiceOwnership.getOwner(client, '900000000000000001'), 'stream');

    // Matching expectedOwner releases cleanly
    assert.equal(voiceOwnership.release(client, '900000000000000001', 'stream'), true);
    assert.equal(voiceOwnership.getOwner(client, '900000000000000001'), null);

    // isBotGatewaySession distinguishes bot shard vs PC/mobile session
    assert.equal(voiceOwnership.isBotGatewaySession(client, 'bot-shard-session-123'), true);
    assert.equal(voiceOwnership.isBotGatewaySession(client, 'pc-other-device-session-999'), false);
    assert.equal(voiceOwnership.isBotGatewaySession(client, ''), true);

    // Client without shard session IDs falls back to true (mock-safe)
    assert.equal(voiceOwnership.isBotGatewaySession({ ws: {} }, 'any-session'), true);
});

// ── Stream Badge voice conflict & multi-device fixes ─────────────────────────

test('Stream Badge cleanupRuntime & stop release ownership and send guild-scoped leave (never guild_id: null)', async () => {
    const sentPayloads = [];
    const shard = {
        sessionId: 'bot-session-abc',
        send(payload) { sentPayloads.push(payload); },
    };
    const shards = new Map([[0, shard]]);
    shards.first = () => shard;

    const client = {
        user: { id: '123456789012345678' },
        guilds: { cache: new Map([['900000000000000002', { id: '900000000000000002', shardId: 0 }]]) },
        ws: {
            shards,
            broadcast(payload) { sentPayloads.push(payload); },
        },
    };

    let vcStopped = 0;
    let streamStopped = 0;
    let unpatchedLeaveCalled = 0;
    const gatewayEmitter = new EventEmitter();
    gatewayEmitter.on('VOICE_STATE_UPDATE', () => {});
    gatewayEmitter.on('VOICE_SERVER_UPDATE', () => {});

    const fakeStreamer = {
        _voiceConnection: {
            guildId: '900000000000000002',
            channelId: '222222222222222222',
            stop() { vcStopped += 1; },
        },
        get voiceConnection() { return this._voiceConnection; },
        _gatewayEmitter: gatewayEmitter,
        stopStream() { streamStopped += 1; },
        signalVideo() {},
        leaveVoice() {
            unpatchedLeaveCalled += 1;
            sentPayloads.push({ op: 4, d: { guild_id: null, channel_id: null } });
        },
        signalLeaveVoice() {
            sentPayloads.push({ op: 4, d: { guild_id: null, channel_id: null } });
        },
        joinVoice() { return Promise.resolve(); },
    };

    patchStreamerInstance(fakeStreamer, client);
    manager.streamers.set(client, fakeStreamer);

    const accKey = '77';
    const session = manager.getOrCreateSession(accKey);
    session.client = client;
    session.guildId = '900000000000000002';
    session.channelId = '222222222222222222';
    session.shouldRun = true;
    session.status = 'streaming';

    voiceOwnership.claim(client, '900000000000000002', 'stream', '222222222222222222');

    try {
        await manager.stop(accKey, { silent: true });

        assert.equal(vcStopped, 1);
        assert.equal(streamStopped, 1);
        assert.equal(unpatchedLeaveCalled, 0);
        assert.equal(fakeStreamer.voiceConnection, undefined);
        assert.equal(gatewayEmitter.listenerCount('VOICE_STATE_UPDATE'), 0);
        assert.equal(gatewayEmitter.listenerCount('VOICE_SERVER_UPDATE'), 0);
        assert.equal(voiceOwnership.getOwner(client, '900000000000000002'), null);

        // Exactly one guild-scoped OP 4 disconnect; NEVER guild_id: null
        const op4Payloads = sentPayloads.filter((p) => p && p.op === 4);
        assert.equal(op4Payloads.length, 1);
        assert.equal(op4Payloads[0].d.guild_id, '900000000000000002');
        assert.equal(op4Payloads[0].d.channel_id, null);
        assert.ok(sentPayloads.every((p) => p?.d?.guild_id !== null), 'must never send guild_id: null');

        // Direct patched signalLeaveVoice also uses guild-scoped leave and never sends guild_id: null
        sentPayloads.length = 0;
        fakeStreamer._lastGuildId = '900000000000000002';
        fakeStreamer.signalLeaveVoice();
        assert.equal(sentPayloads.length, 1);
        assert.equal(sentPayloads[0].d.guild_id, '900000000000000002');
        assert.equal(sentPayloads[0].d.channel_id, null);
    } finally {
        manager.sessions.delete(accKey);
        manager.streamers.delete(client);
    }
});

test('patchStreamerInstance filters out PC/mobile and other-guild VOICE_STATE_UPDATE packets', () => {
    const shards = new Map([[0, { sessionId: 'bot-sid-1' }]]);
    const client = {
        user: { id: '123456789012345678' },
        ws: { shards },
    };
    const gatewayEmitter = new EventEmitter();
    const received = [];
    gatewayEmitter.on('VOICE_STATE_UPDATE', (d) => received.push(d));

    const streamer = {
        _voiceConnection: { guildId: '900000000000000002' },
        get voiceConnection() { return this._voiceConnection; },
        _gatewayEmitter: gatewayEmitter,
        signalLeaveVoice() {},
    };
    patchStreamerInstance(streamer, client);

    // 1. PC/mobile session in same guild -> blocked
    gatewayEmitter.emit('VOICE_STATE_UPDATE', {
        user_id: '123456789012345678',
        guild_id: '900000000000000002',
        session_id: 'pc-sid-999',
    });
    // 2. Bot session in DIFFERENT guild -> blocked
    gatewayEmitter.emit('VOICE_STATE_UPDATE', {
        user_id: '123456789012345678',
        guild_id: '900000000000000001',
        session_id: 'bot-sid-1',
    });
    // 3. Bot session in SAME guild -> allowed
    gatewayEmitter.emit('VOICE_STATE_UPDATE', {
        user_id: '123456789012345678',
        guild_id: '900000000000000002',
        session_id: 'bot-sid-1',
    });

    assert.equal(received.length, 1);
    assert.equal(received[0].session_id, 'bot-sid-1');
    assert.equal(received[0].guild_id, '900000000000000002');
});

test('ensureVoiceStateWatcher ignores PC/mobile voiceStateUpdate and reconnects on bot own disconnect', () => {
    const shards = new Map([[0, { sessionId: 'bot-sid-1' }]]);
    const client = new EventEmitter();
    client.user = { id: '123456789012345678' };
    client.ws = { shards };

    const accKey = '78';
    const session = manager.getOrCreateSession(accKey);
    session.client = client;
    session.guildId = '900000000000000002';
    session.channelId = '222222222222222222';
    session.shouldRun = true;
    session.status = 'streaming';

    const origReconnect = manager.triggerReconnectIfNeeded;
    const reconnectCalls = [];
    manager.triggerReconnectIfNeeded = (acc, reason) => {
        reconnectCalls.push({ acc, reason });
    };

    try {
        manager.ensureVoiceStateWatcher(client, accKey);

        // PC/mobile activity in same guild must be ignored
        client.emit(
            'voiceStateUpdate',
            { id: '123456789012345678', guild: { id: '900000000000000002' }, channelId: '222222222222222222', sessionId: 'pc-sid-999' },
            { id: '123456789012345678', guild: { id: '900000000000000002' }, channelId: '444444444444444444', sessionId: 'pc-sid-999' }
        );
        assert.equal(reconnectCalls.length, 0);

        // Bot's own session disconnected -> triggers reconnect
        client.emit(
            'voiceStateUpdate',
            { id: '123456789012345678', guild: { id: '900000000000000002' }, channelId: '222222222222222222', sessionId: 'bot-sid-1' },
            { id: '123456789012345678', guild: { id: '900000000000000002' }, channelId: null, sessionId: 'bot-sid-1' }
        );
        assert.equal(reconnectCalls.length, 1);
        assert.equal(reconnectCalls[0].reason, 'Disconnected from voice channel');
    } finally {
        manager.triggerReconnectIfNeeded = origReconnect;
        manager.sessions.delete(accKey);
        manager.voiceListeners.delete(client);
    }
});

test('cleanupConflictingVoiceModules cleans only the target guild and leaves other guilds intact', async () => {
    const destroyedPlayers = [];
    const client = {
        user: { id: '123456789012345678' },
        lavalink: {
            async destroyPlayer(gid) { destroyedPlayers.push(gid); },
        },
        queueManager: new Map([
            ['900000000000000001', { tracks: ['a'] }],
            ['900000000000000002', { tracks: ['b'] }],
        ]),
        lavalinkVoiceStates: {
            '900000000000000001': { sessionId: 's1' },
            '900000000000000002': { sessionId: 's2' },
        },
        ttsMap: new Map([
            ['900000000000000001', 'ch1'],
            ['900000000000000002', 'ch2'],
        ]),
    };

    voiceOwnership.claim(client, '900000000000000001', 'music', '111');
    voiceOwnership.claim(client, '900000000000000002', 'music', '222');

    await cleanupConflictingVoiceModules(client, '900000000000000001');

    assert.deepEqual(destroyedPlayers, ['900000000000000001']);
    assert.equal(client.queueManager.has('900000000000000001'), false);
    assert.equal(client.queueManager.has('900000000000000002'), true);
    assert.equal(client.lavalinkVoiceStates['900000000000000001'], undefined);
    assert.ok(client.lavalinkVoiceStates['900000000000000002']);
    assert.equal(client.ttsMap.has('900000000000000001'), false);
    assert.equal(client.ttsMap.has('900000000000000002'), true);
    assert.equal(voiceOwnership.getOwner(client, '900000000000000001'), null);
    assert.equal(voiceOwnership.getOwner(client, '900000000000000002'), 'music');
});

// ── commands/tts.js voiceOwnership & conflict cleanup ────────────────────────

test('commands/tts.js: !tts on cleans Lavalink unconditionally without existing @discordjs/voice conn, and !tts off destroys conn & releases ownership', async () => {
    const guildId = '900000000000000001';
    const otherGuildId = '900000000000000002';
    const vcId = '222222222222222222';

    const destroyedPlayers = [];
    const joinCalls = [];
    const connections = new Map();
    let destroyedConnCount = 0;

    const fakeVoice = {
        getVoiceConnection(gid, group) {
            return connections.get(`${gid}:${group}`) || null;
        },
        joinVoiceChannel(opts) {
            joinCalls.push(opts);
            const conn = {
                joinConfig: { channelId: opts.channelId, guildId: opts.guildId },
                destroy() {
                    destroyedConnCount += 1;
                    connections.delete(`${opts.guildId}:${opts.group}`);
                },
            };
            connections.set(`${opts.guildId}:${opts.group}`, conn);
            return conn;
        },
    };

    const targetVC = {
        id: vcId,
        name: 'Lounge',
        guild: { id: guildId, voiceAdapterCreator: () => ({}) },
    };
    const guildObj = {
        id: guildId,
        voiceAdapterCreator: () => ({}),
        channels: { cache: new Map([[vcId, targetVC]]) },
        me: { voice: { channel: targetVC, sessionId: 'bot-sid-1' } },
    };

    const client = {
        accountIndex: 1,
        user: { id: '123456789012345678' },
        ws: { shards: new Map([[0, { sessionId: 'bot-sid-1' }]]) },
        lavalink: {
            async destroyPlayer(gid) { destroyedPlayers.push(gid); },
        },
        queueManager: new Map([[guildId, { tracks: ['song1'] }]]),
        lavalinkVoiceStates: { [guildId]: { sessionId: 'bot-sid-1' } },
    };

    // Music owns this guild, and NO @discordjs/voice connection exists yet
    voiceOwnership.claim(client, guildId, 'music', vcId);

    // Stream Badge is running in a DIFFERENT guild -> must NOT be stopped by !tts on in guildId
    const origGetStatus = manager.getStatus;
    const origStop = manager.stop;
    const streamStopCalls = [];
    manager.getStatus = () => ({ isRunning: true, guildId: otherGuildId });
    manager.stop = async (acc) => { streamStopCalls.push(acc); };

    const replies = [];
    const makeMessage = () => ({
        guild: guildObj,
        channel: { id: '111111111111111111' },
        member: { voice: { channel: targetVC } },
        async reply(text) {
            replies.push(text);
            return { delete: async () => {} };
        },
    });

    ttsCommand._setVoiceModule(fakeVoice);
    try {
        // 1. !tts on: cleans Lavalink even without old @discordjs/voice connection
        await ttsCommand.execute(makeMessage(), ['on'], client);

        assert.deepEqual(destroyedPlayers, [guildId], 'Lavalink player must be destroyed unconditionally');
        assert.equal(client.queueManager.has(guildId), false);
        assert.equal(client.lavalinkVoiceStates[guildId], undefined);
        assert.equal(streamStopCalls.length, 0, 'Stream Badge in another guild must NOT be stopped');
        assert.equal(joinCalls.length, 1);
        assert.equal(joinCalls[0].channelId, vcId);
        assert.equal(voiceOwnership.getOwner(client, guildId), 'tts');
        assert.equal(client.ttsMap.get(guildId), '111111111111111111');
        assert.ok(connections.has(`${guildId}:${client.user.id}`));

        // 2. !tts off: clears ttsMap, destroys @discordjs/voice connection, and releases 'tts' ownership
        await ttsCommand.execute(makeMessage(), ['off'], client);

        assert.equal(client.ttsMap.has(guildId), false);
        assert.equal(destroyedConnCount, 1, '@discordjs/voice connection must be destroyed on !tts off');
        assert.equal(connections.has(`${guildId}:${client.user.id}`), false);
        assert.equal(voiceOwnership.getOwner(client, guildId), null);

        // 3. !tts on stops Stream Badge when running in the SAME guild
        manager.getStatus = () => ({ isRunning: true, guildId });
        await ttsCommand.execute(makeMessage(), ['on'], client);
        assert.equal(streamStopCalls.length, 1, 'Stream Badge in SAME guild must be stopped');
        assert.equal(voiceOwnership.getOwner(client, guildId), 'tts');

        // 4. !tts off must NOT destroy connection if another owner ('recorder') owns the guild
        voiceOwnership.claim(client, guildId, 'recorder', vcId);
        const beforeDestroy = destroyedConnCount;
        await ttsCommand.execute(makeMessage(), ['off'], client);
        assert.equal(destroyedConnCount, beforeDestroy, 'must not destroy recorder connection');
        assert.equal(voiceOwnership.getOwner(client, guildId), 'recorder');
        voiceOwnership.release(client, guildId, 'recorder');
    } finally {
        ttsCommand._setVoiceModule(null);
        manager.getStatus = origGetStatus;
        manager.stop = origStop;
    }
});
