/**
 * Test worker/src/urlGuard.js (read-only — file milik worker, tidak diubah
 * di sini). Hanya memakai IP literal / hostname yang tidak butuh DNS,
 * supaya test tidak bergantung jaringan eksternal.
 */
'use strict';

require('./helpers/env');
require('./helpers/stubs');

const test = require('node:test');
const assert = require('node:assert/strict');
const {
    assertPublicHttpUrl,
    isSafeHttpUrlSync,
    isBlockedHostLiteral,
} = require('../worker/src/urlGuard');

test('isBlockedHostLiteral: localhost, private, metadata, link-local', () => {
    for (const host of ['localhost', 'x.localhost', 'a.local', '127.0.0.1', '10.0.0.5', '192.168.1.1', '172.16.0.1', '169.254.169.254', 'metadata.google.internal', '::1', '0.0.0.0']) {
        assert.equal(isBlockedHostLiteral(host), true, host);
    }
    for (const host of ['example.com', '8.8.8.8', '1.1.1.1', 'i.ytimg.com']) {
        assert.equal(isBlockedHostLiteral(host), false, host);
    }
});

test('isSafeHttpUrlSync: skema + host literal', () => {
    assert.equal(isSafeHttpUrlSync('https://example.com/a.png'), true);
    assert.equal(isSafeHttpUrlSync('http://127.0.0.1/x'), false);
    assert.equal(isSafeHttpUrlSync('ftp://example.com'), false);
    assert.equal(isSafeHttpUrlSync('bukan url'), false);
    assert.equal(isSafeHttpUrlSync(''), false);
});

test('assertPublicHttpUrl menolak IP private & rentang IPv6 khusus tanpa DNS', async () => {
    await assert.rejects(assertPublicHttpUrl('http://127.0.0.1/admin'), /private\/local/);
    await assert.rejects(assertPublicHttpUrl('http://10.1.2.3/x'), /private\/local/);
    await assert.rejects(assertPublicHttpUrl('http://169.254.169.254/'), /private\/local/);
    await assert.rejects(assertPublicHttpUrl('http://[::7f00:1]/'), /private\/local/);
    await assert.rejects(assertPublicHttpUrl('http://[64:ff9b::127.0.0.1]/'), /private\/local/);
    await assert.rejects(assertPublicHttpUrl('http://[2002:7f00:1::]/'), /private\/local/);
    await assert.rejects(assertPublicHttpUrl('http://[2001::1]/'), /private\/local/);
    await assert.rejects(assertPublicHttpUrl('http://[fec0::1]/'), /private\/local/);
    await assert.rejects(assertPublicHttpUrl('gopher://example.com/'), /http\/https/);
});
