/**
 * Test utils/config.js: parsing env, default PORT terpusat (2105),
 * dan validate() (peringatan tanpa throw — fail-closed tetap di worker).
 */
'use strict';

require('./helpers/env');
require('./helpers/stubs');

const test = require('node:test');
const assert = require('node:assert/strict');

// PORT sengaja tidak diset di tests/helpers/env.js — default harus 2105.
delete process.env.PORT;
const config = require('../utils/config');

test('PORT default 2105 bila env tidak diset', () => {
    assert.equal(config.PORT, 2105);
    assert.equal(config.config.PORT, 2105);
    assert.equal(config.LOCAL_WORKER_URL, 'http://127.0.0.1:2105/worker-api');
});

test('parseIntEnv / parseBoolEnv / parseListEnv', () => {
    process.env.__T_INT = '42';
    process.env.__T_BAD = 'bukan-angka';
    process.env.__T_BOOL = 'yes';
    process.env.__T_LIST = 'a, b,,c ';
    assert.equal(config.parseIntEnv('__T_INT', 1), 42);
    assert.equal(config.parseIntEnv('__T_BAD', 7), 7);
    assert.equal(config.parseIntEnv('__T_MISSING', 7), 7);
    assert.equal(config.parseBoolEnv('__T_BOOL', false), true);
    assert.equal(config.parseBoolEnv('__T_MISSING', true), true);
    assert.deepEqual(config.parseListEnv('__T_LIST'), ['a', 'b', 'c']);
    delete process.env.__T_INT;
    delete process.env.__T_BAD;
    delete process.env.__T_BOOL;
    delete process.env.__T_LIST;
});

test('validate() tanpa error dengan env dummy, tapi tidak throw', () => {
    const { errors } = config.validate();
    assert.deepEqual(errors, []);
});

test('validate() melaporkan secret & APP_USER yang hilang (tanpa throw)', () => {
    const { errors, warnings } = config.validate({
        ...config.config,
        WORKER_SECRET: '',
        APP_USER: '',
        APP_PASS: '',
        LAVALINK_REST: '',
        LAVALINK_WS: '',
    });
    assert.ok(errors.some((e) => e.includes('WORKER_SECRET')), errors.join('; '));
    assert.ok(warnings.some((w) => w.includes('APP_USER')), warnings.join('; '));
    assert.ok(warnings.some((w) => w.includes('APP_PASS')), warnings.join('; '));
    assert.ok(warnings.some((w) => w.includes('LAVALINK')), warnings.join('; '));
});

test('parseTrustProxy & parseTrustProxyEnv memparsing nilai TRUST_PROXY dengan aman', () => {
    assert.equal(config.parseTrustProxy(undefined), false);
    assert.equal(config.parseTrustProxy(''), false);
    assert.equal(config.parseTrustProxy('false'), false);
    assert.equal(config.parseTrustProxy('0'), false);
    assert.equal(config.parseTrustProxy('no'), false);
    assert.equal(config.parseTrustProxy('off'), false);
    assert.equal(config.parseTrustProxy('true'), 1);
    assert.equal(config.parseTrustProxy('1'), 1);
    assert.equal(config.parseTrustProxy('yes'), 1);
    assert.equal(config.parseTrustProxy('on'), 1);
    assert.equal(config.parseTrustProxy('loopback'), 'loopback');
    assert.equal(config.parseTrustProxy('LINKLOCAL'), 'linklocal');
    assert.equal(config.parseTrustProxy('uniquelocal'), 'uniquelocal');
    assert.equal(config.parseTrustProxy('2'), 2);
    assert.equal(config.parseTrustProxy(3), 3);
    assert.equal(config.parseTrustProxy(0), false);
    assert.equal(config.parseTrustProxy(true), 1);
    assert.equal(config.parseTrustProxy(false), false);
    assert.equal(config.parseTrustProxy('127.0.0.1, 10.0.0.0/8'), '127.0.0.1, 10.0.0.0/8');

    const prev = process.env.TRUST_PROXY;
    try {
        delete process.env.TRUST_PROXY;
        assert.equal(config.parseTrustProxyEnv('TRUST_PROXY', false), false);
        process.env.TRUST_PROXY = '1';
        assert.equal(config.parseTrustProxyEnv('TRUST_PROXY', false), 1);
        process.env.TRUST_PROXY = 'true';
        assert.equal(config.parseTrustProxyEnv('TRUST_PROXY', false), 1);
        process.env.TRUST_PROXY = 'loopback';
        assert.equal(config.parseTrustProxyEnv('TRUST_PROXY', false), 'loopback');
        process.env.TRUST_PROXY = 'false';
        assert.equal(config.parseTrustProxyEnv('TRUST_PROXY', false), false);
    } finally {
        if (prev === undefined) delete process.env.TRUST_PROXY;
        else process.env.TRUST_PROXY = prev;
    }
});
