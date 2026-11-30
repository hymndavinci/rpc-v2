/**
 * Test helper utils/workerJobUtils.js: format, clamp/validasi (#5),
 * dan downloadBuffer dengan byte cap + SSRF guard (#12).
 * Tidak ada akses jaringan eksternal — download diuji via server HTTP lokal.
 */
'use strict';

require('./helpers/env');
require('./helpers/stubs');

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const {
    codeBlock, isUrl, fmtSize, fmtDuration, extFromUrl,
    clampInt, clampJobOpts, validateMediaFormat,
    AUDIO_FORMATS, VIDEO_FORMATS,
    downloadBuffer, downloadPublicBuffer, localDownloadUrl,
    DEFAULT_MAX_DOWNLOAD_BYTES,
} = require('../utils/workerJobUtils');

test('codeBlock membungkus + memotong + menetralkan backtick', () => {
    assert.equal(codeBlock('hi'), '```\nhi\n```');
    assert.ok(codeBlock('a'.repeat(5000)).length <= 3900 + 10);
    assert.ok(!codeBlock('x```y').includes('```y'));
});

test('isUrl hanya menerima http/https', () => {
    assert.equal(isUrl('https://example.com/x'), true);
    assert.equal(isUrl('http://127.0.0.1:2105/a'), true);
    assert.equal(isUrl('ftp://example.com'), false);
    assert.equal(isUrl('bukan url'), false);
    assert.equal(isUrl(''), false);
});

test('fmtSize / fmtDuration', () => {
    assert.equal(fmtSize(0), '?');
    assert.equal(fmtSize(2.5), '2.5 MB');
    assert.equal(fmtSize(0.5), '512 KB');
    assert.equal(fmtDuration(0), '?');
    assert.equal(fmtDuration(45), '45s');
    assert.equal(fmtDuration(90), '1m 30s');
    assert.equal(fmtDuration(3661), '1h 1m');
});

test('extFromUrl', () => {
    assert.equal(extFromUrl('https://x/y/file.MP3?z=1'), 'mp3');
    assert.equal(extFromUrl('https://x/y/noext'), 'bin');
    assert.equal(extFromUrl('bukan url', 'png'), 'png');
});

test('clampInt + clampJobOpts (#5)', () => {
    assert.equal(clampInt('abc', 0, 10, 5), 5);
    assert.equal(clampInt(999, 0, 10, 5), 10);
    assert.equal(clampInt(-3, 0, 10, 5), 0);

    // delay 1 jam -> 15 dtk; viewport raksasa -> batas atas; maxHeight kecil -> batas bawah
    const clamped = clampJobOpts({ delay: 3600000, width: 5000, height: 100, maxHeight: 50, crf: 99, fps: 0, keep: 'x' });
    assert.equal(clamped.delay, 15000);
    assert.equal(clamped.width, 1920);
    assert.equal(clamped.height, 240);
    assert.equal(clamped.maxHeight, 144);
    assert.equal(clamped.crf, 51);
    assert.equal(clamped.fps, 1);
    assert.equal(clamped.keep, 'x');

    // field yang tidak ada tidak disuntik
    assert.deepEqual(clampJobOpts({}), {});
    assert.deepEqual(clampJobOpts({ delay: 5000 }), { delay: 5000 });
});

test('validateMediaFormat menolak traversal + format tak dikenal', () => {
    assert.deepEqual(validateMediaFormat('audio', 'mp3'), { ok: true, format: 'mp3' });
    assert.deepEqual(validateMediaFormat('audio', 'MP3'), { ok: true, format: 'mp3' });
    assert.deepEqual(validateMediaFormat('video', 'webm'), { ok: true, format: 'webm' });
    assert.equal(validateMediaFormat('video', '../../../../x').ok, false);
    assert.equal(validateMediaFormat('video', 'mp3').ok, false);
    assert.equal(validateMediaFormat('audio', 'mp4').ok, false);
    assert.equal(validateMediaFormat('audio', '').ok, false);
    assert.ok(AUDIO_FORMATS.includes('mp3') && AUDIO_FORMATS.includes('opus'));
    assert.ok(VIDEO_FORMATS.includes('mp4') && VIDEO_FORMATS.includes('mkv'));
});

test('localDownloadUrl melokalkan URL file worker', () => {
    delete process.env.LOCAL_WORKER_URL;
    delete process.env.WORKER_PORT;
    const local = localDownloadUrl('http://203.0.113.10:2105/worker-api/files/abc.png?x=1');
    assert.ok(local.startsWith('http://127.0.0.1:'), local);
    assert.ok(local.includes('/worker-api/files/abc.png?x=1'), local);
    // URL non-worker tidak diubah
    assert.equal(localDownloadUrl('https://example.com/a.png'), 'https://example.com/a.png');
});

test('DEFAULT_MAX_DOWNLOAD_BYTES = batas attachment Discord (25 MB)', () => {
    assert.equal(DEFAULT_MAX_DOWNLOAD_BYTES, 25 * 1024 * 1024);
});

function startServer(handler) {
    return new Promise((resolve) => {
        const server = http.createServer(handler);
        server.listen(0, '127.0.0.1', () => resolve(server));
    });
}

test('downloadBuffer: sukses, redirect, dan byte cap', async () => {
    const big = Buffer.alloc(3000, 'x');
    const server = await startServer((req, res) => {
        if (req.url === '/small') { res.writeHead(200); res.end('hello'); }
        else if (req.url === '/redir') { res.writeHead(302, { location: '/small' }); res.end(); }
        else if (req.url === '/big') { res.writeHead(200); res.end(big); }
        else if (req.url === '/lies') { res.writeHead(200, { 'content-length': '999999999' }); res.end('tiny'); }
        else { res.writeHead(404); res.end(); }
    });
    try {
        const base = `http://127.0.0.1:${server.address().port}`;
        const small = await downloadBuffer(`${base}/small`);
        assert.equal(small.toString(), 'hello');
        const redir = await downloadBuffer(`${base}/redir`);
        assert.equal(redir.toString(), 'hello');
        await assert.rejects(downloadBuffer(`${base}/big`, { maxBytes: 1024 }), /melebihi batas/);
        await assert.rejects(downloadBuffer(`${base}/lies`), /terlalu besar/);
        await assert.rejects(downloadBuffer(`${base}/missing`), /HTTP 404/);
    } finally {
        server.close();
    }
});

test('downloadPublicBuffer menolak URL private/local (#12)', async () => {
    // IP literal private ditolak tanpa perlu DNS.
    await assert.rejects(
        downloadPublicBuffer('http://127.0.0.1:2105/worker-api/files/x.png'),
        /private\/local/
    );
    await assert.rejects(
        downloadPublicBuffer('http://169.254.169.254/latest/meta-data/'),
        /private\/local/
    );
    await assert.rejects(
        downloadPublicBuffer('http://localhost:3000/x'),
        /private\/local/
    );
});
