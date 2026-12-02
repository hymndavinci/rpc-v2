'use strict';

require('./helpers/env');
require('./helpers/stubs');

const test = require('node:test');
const assert = require('node:assert/strict');

const statusManager = require('../commands/statusManager');

test('normalizeDevice accepts desktop/mobile/vr and falls back to desktop', () => {
    assert.equal(statusManager.normalizeDevice('vr'), 'vr');
    assert.equal(statusManager.normalizeDevice('VR'), 'vr');
    assert.equal(statusManager.normalizeDevice('mobile'), 'mobile');
    assert.equal(statusManager.normalizeDevice('desktop'), 'desktop');
    assert.equal(statusManager.normalizeDevice('unknown'), 'desktop');
    assert.equal(statusManager.normalizeDevice(null), 'desktop');
});

test('getDeviceWsProperties returns Discord VR / Android / Client profiles', () => {
    assert.deepEqual(statusManager.getDeviceWsProperties('vr'), {
        os: 'android',
        browser: 'Discord VR',
        device: 'Discord VR',
    });
    assert.deepEqual(statusManager.getDeviceWsProperties('mobile'), {
        os: 'Android',
        browser: 'Discord Android',
        device: 'Discord Android',
    });
    assert.deepEqual(statusManager.getDeviceWsProperties('desktop'), {
        os: 'Windows',
        browser: 'Discord Client',
    });
});

test('applyClientDeviceProperties updates ws.properties and only reconnects shard when changed', () => {
    const destroyCalls = [];
    const mockClient = {
        options: {
            ws: {
                properties: {
                    os: 'Windows',
                    browser: 'Discord Client',
                    os_arch: 'x64',
                    native_build_number: 69976,
                    release_channel: 'stable',
                },
            },
        },
        ws: {
            shards: new Map([
                [0, { destroy: (opts) => destroyCalls.push(opts) }],
            ]),
        },
    };

    // Switch desktop -> vr with reconnect: true
    const toVr = statusManager.applyClientDeviceProperties(mockClient, 'vr', { reconnect: true });
    assert.equal(toVr.device, 'vr');
    assert.equal(toVr.changed, true);
    assert.equal(toVr.reconnecting, true);
    assert.equal(mockClient.options.ws.properties.os, 'android');
    assert.equal(mockClient.options.ws.properties.browser, 'Discord VR');
    assert.equal(mockClient.options.ws.properties.device, 'Discord VR');
    assert.equal('os_arch' in mockClient.options.ws.properties, false);
    assert.equal('native_build_number' in mockClient.options.ws.properties, false);
    assert.equal(mockClient.options.ws.properties.release_channel, 'stable');
    assert.deepEqual(destroyCalls, [{ closeCode: 4000, reset: true }]);

    // Applying vr again should NOT trigger another reconnect
    const sameVr = statusManager.applyClientDeviceProperties(mockClient, 'vr', { reconnect: true });
    assert.equal(sameVr.changed, false);
    assert.equal(sameVr.reconnecting, false);
    assert.equal(destroyCalls.length, 1);

    // Switching back to desktop clears `device` property and reconnects
    const toDesktop = statusManager.applyClientDeviceProperties(mockClient, 'desktop', { reconnect: true });
    assert.equal(toDesktop.device, 'desktop');
    assert.equal(toDesktop.changed, true);
    assert.equal(toDesktop.reconnecting, true);
    assert.equal(mockClient.options.ws.properties.os, 'Windows');
    assert.equal(mockClient.options.ws.properties.browser, 'Discord Client');
    assert.equal('device' in mockClient.options.ws.properties, false);
    assert.equal(destroyCalls.length, 2);
});
