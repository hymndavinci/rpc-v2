/**
 * Regression tests for security & core stability hardening:
 * - utils/jsonStore.js: corrupt file preservation (.corrupt.<ts>) & peek()
 * - music/queue.js: Queue.has(guildId)
 * - dashboard/middleware/csrf.js: skip /assets & /uploads, exact /worker-api boundary
 * - worker/src/fileAuth.js: HMAC-SHA256 signed URL verification & expiry
 * - uptimeMonitor.js: SSRF rejection on private/loopback URLs
 * - utils/workerClient.js: fail-closed at request time without crashing on require()
 */
'use strict';

require('./helpers/env');
require('./helpers/stubs');

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createStore } = require('../utils/jsonStore');
const Queue = require('../music/queue');
const { csrfProtection } = require('../dashboard/middleware/csrf');
const fileAuth = require('../worker/src/fileAuth');
const uptimeMonitor = require('../uptimeMonitor');
const workerClient = require('../utils/workerClient');

test('jsonStore preserves corrupt file as .corrupt.<ts> and exposes read-only peek()', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hymn-jsonstore-'));
    const file = path.join(dir, 'sample.json');
    try {
        fs.writeFileSync(file, '{ broken json', 'utf8');
        const store = createStore(file, { defaultValue: () => ({ ok: true }) });
        assert.deepEqual(store.peek(), { ok: true });

        const files = fs.readdirSync(dir);
        assert.ok(
            files.some((f) => f.startsWith('sample.json.corrupt.')),
            `expected .corrupt backup in ${files.join(', ')}`
        );

        store.set({ ok: false, count: 2 });
        assert.equal(store.peek().count, 2);
        store.flush();
    } finally {
        fs.rmSync(dir, { recursive: true, force: true });
    }
});

test('music/queue Queue.has(guildId) tracks active queues accurately', () => {
    const qm = new Queue();
    assert.equal(qm.has('900000000000000001'), false);
    qm.create('900000000000000001');
    assert.equal(qm.has('900000000000000001'), true);
    qm.delete('900000000000000001');
    assert.equal(qm.has('900000000000000001'), false);
});

test('csrf middleware skips cookie issuance on /assets and /uploads and checks exact /worker-api boundary', () => {
    function runCsrf(method, reqPath, cookies = {}, headers = {}) {
        const setCookies = [];
        let statusCode = 200;
        let jsonBody = null;
        let nextCalled = false;
        const req = { method, path: reqPath, cookies, headers, secure: false, protocol: 'http' };
        const res = {
            cookie(name, val) { setCookies.push({ name, val }); },
            status(code) { statusCode = code; return res; },
            json(body) { jsonBody = body; return res; },
        };
        csrfProtection(req, res, () => { nextCalled = true; });
        return { setCookies, statusCode, jsonBody, nextCalled };
    }

    const assetRes = runCsrf('GET', '/assets/index-abc.js');
    assert.equal(assetRes.nextCalled, true);
    assert.equal(assetRes.setCookies.length, 0);

    const uploadRes = runCsrf('GET', '/uploads/rpc/avatar.png');
    assert.equal(uploadRes.nextCalled, true);
    assert.equal(uploadRes.setCookies.length, 0);

    const workerRes = runCsrf('POST', '/worker-api/jobs');
    assert.equal(workerRes.nextCalled, true);

    // /worker-api-evil must NOT bypass CSRF
    const spoofedRes = runCsrf('POST', '/worker-api-evil/jobs');
    assert.equal(spoofedRes.nextCalled, false);
    assert.equal(spoofedRes.statusCode, 403);
});

test('worker/src/fileAuth signs and verifies valid file URLs and rejects tampered/expired ones', () => {
    const signed = fileAuth.signFileUrl('http://127.0.0.1:2105/worker-api/files/job123.png');
    const parsed = new URL(signed);
    const exp = parsed.searchParams.get('exp');
    const sig = parsed.searchParams.get('sig');
    assert.ok(exp && sig);
    assert.equal(fileAuth.verifyFileSignature({ baseUrl: '/worker-api/files', path: '/job123.png', query: { exp, sig } }), true);
    assert.equal(fileAuth.verifyFileSignature({ baseUrl: '/worker-api/files', path: '/other.png', query: { exp, sig } }), false);
    assert.equal(fileAuth.verifyFileSignature({ baseUrl: '/worker-api/files', path: '/job123.png', query: { exp: '1', sig } }), false);
});

test('uptimeMonitor.addMonitor rejects private/loopback URLs (SSRF)', async () => {
    await assert.rejects(
        uptimeMonitor.addMonitor('local', 'http://127.0.0.1:2105/api/health', 60),
        /private\/local/
    );
    await assert.rejects(
        uptimeMonitor.addMonitor('meta', 'http://169.254.169.254/latest/meta-data/', 60),
        /private\/local/
    );
});

test('workerClient fails closed at request time when WORKER_SECRET is unset', async () => {
    const prev = process.env.WORKER_SECRET;
    process.env.WORKER_SECRET = '';
    try {
        assert.equal(workerClient.isConfigured(), false);
        await assert.rejects(
            workerClient.getHealth(),
            (err) => err && err.statusCode === 503
        );
    } finally {
        process.env.WORKER_SECRET = prev;
    }
});
