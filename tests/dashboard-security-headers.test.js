/**
 * Test security headers dashboard (helmet + CSP):
 * - Origin HTTP biasa (mis. Pterodactyl allocation http://host:port) TIDAK
 *   boleh menerima upgrade-insecure-requests, COOP, Origin-Agent-Cluster,
 *   maupun HSTS (yang menyebabkan ERR_SSL_PROTOCOL_ERROR & warning konsol).
 * - Inline theme script di web/dist/index.html diizinkan via SHA-256 hash
 *   (tahan CRLF/LF), tanpa 'unsafe-inline'.
 * - Origin HTTPS tetap menerima seluruh header ketat tersebut.
 */
'use strict';

require('./helpers/env');
require('./helpers/stubs');

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const dashboard = require('../dashboard/index');
const { isHttpsRequest, inlineScriptHashes, createSecurityHeaders, SPA_SHELL_PATH } = dashboard._security;
const TEST_SHELL_PATH = fs.existsSync(SPA_SHELL_PATH)
    ? SPA_SHELL_PATH
    : path.join(__dirname, '..', 'web', 'index.html');

function runMiddleware(mw) {
    const headers = {};
    let nextCalled = false;
    mw(
        {},
        {
            setHeader(k, v) { headers[k.toLowerCase()] = v; },
            removeHeader(k) { delete headers[k.toLowerCase()]; },
        },
        () => { nextCalled = true; },
    );
    assert.equal(nextCalled, true);
    return headers;
}

test('isHttpsRequest mendeteksi HTTP vs HTTPS via req.secure / req.protocol (abaikan header x-forwarded-proto mentah & COOKIE_SECURE)', () => {
    const prev = process.env.COOKIE_SECURE;
    process.env.COOKIE_SECURE = 'true';
    try {
        assert.equal(isHttpsRequest({ secure: false, protocol: 'http', headers: {} }), false);
        assert.equal(isHttpsRequest({ secure: false, protocol: 'http', headers: { 'x-forwarded-proto': 'https' } }), false);
        assert.equal(isHttpsRequest({ secure: false, protocol: 'https', headers: {} }), true);
        assert.equal(isHttpsRequest({ secure: true, protocol: 'http', headers: {} }), true);
    } finally {
        if (prev === undefined) delete process.env.COOKIE_SECURE;
        else process.env.COOKIE_SECURE = prev;
    }
});

test('inlineScriptHashes menghasilkan hash cocok untuk web/dist/index.html dan konsisten antara LF & CRLF', () => {
    const lfHashes = inlineScriptHashes(TEST_SHELL_PATH);
    assert.ok(lfHashes.length >= 1, 'Minimal ada 1 inline script hash di shell index.html');
    assert.match(lfHashes[0], /^'sha256-[A-Za-z0-9+/=]+'$/);

    const tmpFile = path.join(os.tmpdir(), `hymn-crlf-${Date.now()}.html`);
    try {
        const original = fs.readFileSync(TEST_SHELL_PATH, 'utf8');
        fs.writeFileSync(tmpFile, original.replace(/\r?\n/g, '\r\n'), 'utf8');
        const crlfHashes = inlineScriptHashes(tmpFile);
        assert.deepEqual(crlfHashes, lfHashes);
    } finally {
        try { fs.unlinkSync(tmpFile); } catch {}
    }
});

test('HTTP headers tidak mengirim upgrade-insecure-requests, COOP, OAC, atau HSTS, tapi memuat hash script', () => {
    const scriptHashes = inlineScriptHashes(TEST_SHELL_PATH);
    const headers = runMiddleware(createSecurityHeaders({ https: false, scriptHashes }));
    const csp = headers['content-security-policy'] || '';

    assert.ok(!csp.includes('upgrade-insecure-requests'), `HTTP CSP tidak boleh punya upgrade-insecure-requests: ${csp}`);
    assert.ok(csp.includes(scriptHashes[0]), `HTTP CSP harus memuat hash inline script: ${csp}`);
    assert.ok(!csp.includes("'unsafe-inline'") || !csp.split(';').find((d) => d.startsWith('script-src')).includes("'unsafe-inline'"));
    assert.equal(headers['cross-origin-opener-policy'], undefined);
    assert.equal(headers['origin-agent-cluster'], undefined);
    assert.equal(headers['strict-transport-security'], undefined);
});

test('HTTPS headers mengaktifkan upgrade-insecure-requests, COOP, OAC, dan HSTS', () => {
    const scriptHashes = inlineScriptHashes(TEST_SHELL_PATH);
    const headers = runMiddleware(createSecurityHeaders({ https: true, scriptHashes }));
    const csp = headers['content-security-policy'] || '';

    assert.ok(csp.includes('upgrade-insecure-requests'));
    assert.ok(csp.includes(scriptHashes[0]));
    assert.equal(headers['cross-origin-opener-policy'], 'same-origin');
    assert.equal(headers['origin-agent-cluster'], '?1');
    assert.ok(headers['strict-transport-security']);
});
