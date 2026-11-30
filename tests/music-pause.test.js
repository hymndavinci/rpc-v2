/**
 * Test command musik #18 (pause/resume/nowplaying) dengan client + message
 * palsu — tanpa Discord, tanpa Lavalink asli. Memverifikasi kontrak:
 * pause membekukan posisi + set paused, resume melanjutkan, dan antrean
 * TIDAK pernah dihapus oleh keduanya (berbeda dengan stop).
 */
'use strict';

require('./helpers/env');
require('./helpers/stubs');

const test = require('node:test');
const assert = require('node:assert/strict');

const Queue = require('../music/queue');
const pause = require('../commands/pause');
const resume = require('../commands/resume');
const nowplaying = require('../commands/nowplaying');

const TRACK = {
    encoded: 'enc1',
    info: {
        identifier: 'abc',
        title: 'Lagu Test',
        author: 'Artis Test',
        length: 180000,
        uri: 'https://example.com/watch?v=abc',
        sourceName: 'youtube',
    },
};

function makeClient() {
    const queueManager = new Queue();
    const lavalinkCalls = [];
    const client = {
        queueManager,
        lavalink: {
            updatePlayerProperties: async (guildId, props) => {
                lavalinkCalls.push({ guildId, props });
            },
        },
        _lavalinkCalls: lavalinkCalls,
    };
    const queue = queueManager.create('guild-1');
    queue.nowPlaying = TRACK;
    queue.position = 30000;
    queue.lastUpdate = Date.now() - 5000; // sudah jalan 5 dtk sejak update
    queue.songs = [{ ...TRACK, info: { ...TRACK.info, title: 'Berikutnya' } }];
    return { client, queue };
}

function makeMessage() {
    const sent = [];
    return {
        sent,
        message: {
            guild: { id: 'guild-1' },
            channel: { send: async (text) => { sent.push(text); return {}; } },
            deletable: false,
        },
    };
}

test('pause: set paused, panggil lavalink, bekukan posisi, antrean utuh', async () => {
    const { client, queue } = makeClient();
    const { message, sent } = makeMessage();

    await pause.execute(message, [], client);

    assert.equal(queue.paused, true);
    assert.deepEqual(client._lavalinkCalls, [{ guildId: 'guild-1', props: { paused: true } }]);
    // posisi dibekukan ≈ 30000 + 5000 (toleransi eksekusi)
    assert.ok(queue.position >= 35000 && queue.position < 36000, `position=${queue.position}`);
    assert.equal(queue.songs.length, 1, 'pause tidak boleh menghapus antrean');
    assert.match(sent.join('\n'), /PAUSED/);
    assert.match(sent.join('\n'), /Lagu Test/);
});

test('pause saat tidak ada musik / sudah paused', async () => {
    const { client } = makeClient();
    const { message, sent } = makeMessage();

    client.queueManager.delete('guild-1');
    await pause.execute(message, [], client);
    assert.match(sent.join('\n'), /No music is playing/);

    const again = makeClient();
    again.queue.paused = true;
    const m2 = makeMessage();
    await pause.execute(m2.message, [], again.client);
    assert.match(m2.sent.join('\n'), /Already paused/);
    assert.deepEqual(again.client._lavalinkCalls, []);
});

test('resume: lanjutkan + reset lastUpdate, tanpa ubah posisi', async () => {
    const { client, queue } = makeClient();
    queue.paused = true;
    queue.position = 42000;
    const before = queue.lastUpdate;
    const { message, sent } = makeMessage();

    await resume.execute(message, [], client);

    assert.equal(queue.paused, false);
    assert.equal(queue.position, 42000);
    assert.ok(queue.lastUpdate >= before);
    assert.deepEqual(client._lavalinkCalls, [{ guildId: 'guild-1', props: { paused: false } }]);
    assert.match(sent.join('\n'), /RESUMED/);
});

test('resume saat sedang play: no-op', async () => {
    const { client } = makeClient();
    const { message, sent } = makeMessage();
    await resume.execute(message, [], client);
    assert.match(sent.join('\n'), /Already playing/);
    assert.deepEqual(client._lavalinkCalls, []);
});

test('nowplaying: tampilkan judul, posisi berjalan, status Playing/Paused', async () => {
    const { client, queue } = makeClient();
    const { message, sent } = makeMessage();
    await nowplaying.execute(message, [], client);
    const out = sent.join('\n');
    assert.match(out, /NOW PLAYING/);
    assert.match(out, /Lagu Test/);
    assert.match(out, /Playing/);
    assert.match(out, /0:35 \/ 3:00/); // 30000 + 5000 elapsed
    assert.match(out, /Queue: 1 song/);

    queue.paused = true;
    const m2 = makeMessage();
    await nowplaying.execute(m2.message, [], client);
    assert.match(m2.sent.join('\n'), /Paused/);
});

test('pause/resume/nowplaying menolak DM (tanpa guild)', async () => {
    const { client } = makeClient();
    for (const cmd of [pause, resume, nowplaying]) {
        const { message, sent } = makeMessage();
        delete message.guild;
        await cmd.execute(message, [], client);
        assert.match(sent.join('\n'), /only works in servers/);
    }
});

// ── Endpoint dashboard POST /api/music/pause|resume (#18) ───────────────────

const musicRoutes = require('../dashboard/music.routes');

function mountMusicRoutes() {
    const posts = new Map();
    const app = {
        use() {},
        get() {},
        post(path, handler) { posts.set(path, handler); },
    };
    musicRoutes(app, {});
    return posts;
}

function mockRes() {
    const res = { statusCode: 200, body: null };
    res.status = (code) => { res.statusCode = code; return res; };
    res.json = (body) => { res.body = body; return res; };
    return res;
}

test('endpoint POST /api/music/pause|resume terdaftar dan bekerja', async () => {
    const posts = mountMusicRoutes();
    assert.ok(posts.has('/api/music/pause'), 'endpoint pause tidak terdaftar');
    assert.ok(posts.has('/api/music/resume'), 'endpoint resume tidak terdaftar');

    const { client, queue } = makeClient();
    const req = { body: { guildId: 'guild-1' }, client };

    const pauseRes = mockRes();
    await posts.get('/api/music/pause')(req, pauseRes);
    assert.equal(pauseRes.body.success, true);
    assert.equal(pauseRes.body.paused, true);
    assert.equal(queue.paused, true);
    assert.equal(queue.songs.length, 1, 'pause endpoint tidak boleh menghapus antrean');

    const pauseAgainRes = mockRes();
    await posts.get('/api/music/pause')(req, pauseAgainRes);
    assert.equal(pauseAgainRes.body.success, true);
    assert.match(pauseAgainRes.body.message, /Already paused/);

    const resumeRes = mockRes();
    await posts.get('/api/music/resume')(req, resumeRes);
    assert.equal(resumeRes.body.success, true);
    assert.equal(resumeRes.body.paused, false);
    assert.equal(queue.paused, false);
});

test('endpoint pause/resume tanpa musik: success false', async () => {
    const posts = mountMusicRoutes();
    const { client } = makeClient();
    client.queueManager.delete('guild-1');
    const req = { body: { guildId: 'guild-1' }, client };

    const res1 = mockRes();
    await posts.get('/api/music/pause')(req, res1);
    assert.equal(res1.body.success, false);

    const res2 = mockRes();
    await posts.get('/api/music/resume')(req, res2);
    assert.equal(res2.body.success, false);
});
