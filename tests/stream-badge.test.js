'use strict';

require('./helpers/env');
require('./helpers/stubs');

const test = require('node:test');
const assert = require('node:assert/strict');

const {
    manager,
    PRESETS,
    buildFfmpegArgs,
    normalizeAccountConfig,
    isYouTubeUrl,
    needsExternalUrlResolve,
} = require('../streaming/manager');
const streamRoutes = require('../dashboard/stream.routes');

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

test('buildFfmpegArgs: customInput loop mode emits stream_loop and video filter', () => {
    const cfg = normalizeAccountConfig({
        preset: 'standard',
        customInput: 'assets/loop.mp4',
    });
    const args = buildFfmpegArgs(cfg);

    assert.ok(!args.includes('lavfi'), 'customInput mode should not use lavfi');
    assert.ok(hasPair(args, '-stream_loop', '-1'), 'missing -stream_loop -1');
    assert.ok(hasPair(args, '-i', 'assets/loop.mp4'), 'missing -i customInput');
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

test('isYouTubeUrl and needsExternalUrlResolve detect YouTube/platforms vs direct media', () => {
    assert.equal(isYouTubeUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), true);
    assert.equal(isYouTubeUrl('https://youtu.be/dQw4w9WgXcQ'), true);
    assert.equal(isYouTubeUrl('https://youtube.com/live/abc123'), true);
    assert.equal(isYouTubeUrl('https://example.com/video.mp4'), false);

    assert.equal(needsExternalUrlResolve('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), true);
    assert.equal(needsExternalUrlResolve('https://youtu.be/dQw4w9WgXcQ'), true);
    assert.equal(needsExternalUrlResolve('https://www.twitch.tv/shroud'), true);
    assert.equal(needsExternalUrlResolve('https://example.com/video.mp4'), false);
    assert.equal(needsExternalUrlResolve('https://example.com/live.m3u8?token=abc'), false);
    assert.equal(needsExternalUrlResolve('data/stream-default.mp4'), false);
});

test('buildFfmpegArgs: resolved HTTP VOD adds reconnect+loop, live HLS omits stream_loop', () => {
    const cfg = normalizeAccountConfig({ preset: 'low', customInput: 'https://youtu.be/dQw4w9WgXcQ' });

    const vodArgs = buildFfmpegArgs(cfg, {
        input: 'https://rr1---sn.googlevideo.com/videoplayback?id=1',
        isLive: false,
        isHttp: true,
    });
    assert.ok(hasPair(vodArgs, '-reconnect', '1'));
    assert.ok(hasPair(vodArgs, '-reconnect_at_eof', '1'));
    assert.ok(hasPair(vodArgs, '-stream_loop', '-1'));
    assert.ok(hasPair(vodArgs, '-i', 'https://rr1---sn.googlevideo.com/videoplayback?id=1'));

    const liveArgs = buildFfmpegArgs(cfg, {
        input: 'https://manifest.googlevideo.com/api/manifest/hls_variant/index.m3u8',
        isLive: true,
        isHttp: true,
    });
    assert.ok(hasPair(liveArgs, '-reconnect', '1'));
    assert.ok(!liveArgs.includes('-stream_loop'));
    assert.ok(!liveArgs.includes('-re'));
    assert.ok(!liveArgs.includes('-reconnect_at_eof'));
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
