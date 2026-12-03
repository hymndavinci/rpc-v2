'use strict';

require('./helpers/env');
require('./helpers/stubs');

const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const { RichPresence } = require('discord.js-selfbot-v13');
const rpcManager = require('../commands/rpcManager');

const origGetExternal = RichPresence.getExternal;

afterEach(() => {
    RichPresence.getExternal = origGetExternal;
    rpcManager.clearImageCache(9901);
});

describe('commands/rpcManager', () => {
    it('includes button1Url in defaultData alongside button1Text and button2 fields', () => {
        assert.ok(Object.prototype.hasOwnProperty.call(rpcManager.defaultData, 'button1Text'));
        assert.ok(Object.prototype.hasOwnProperty.call(rpcManager.defaultData, 'button1Url'));
        assert.equal(rpcManager.defaultData.button1Url, '');
        assert.ok(Object.prototype.hasOwnProperty.call(rpcManager.defaultData, 'button2Text'));
        assert.ok(Object.prototype.hasOwnProperty.call(rpcManager.defaultData, 'button2Url'));
        assert.equal(rpcManager.IMAGE_NEGATIVE_CACHE_TTL_MS, 5 * 60 * 1000);
    });

    it('negatively caches failed external image URLs within TTL and retries after clearImageCache', async () => {
        const mockClient = { user: { id: '123456789' } };
        const badUrl = 'https://example.com/broken-rpc-image.png';
        let calls = 0;

        const origErr = console.error;
        console.error = () => {};
        RichPresence.getExternal = async () => {
            calls += 1;
            throw new Error('Upstream 404');
        };

        try {
            const first = await rpcManager.resolveImages(badUrl, '', '111222333', mockClient, 9901);
            assert.equal(calls, 1);
            assert.equal(first.large, null);

            // Second call within negative-cache TTL must skip Discord external asset API
            const second = await rpcManager.resolveImages(badUrl, '', '111222333', mockClient, 9901);
            assert.equal(calls, 1);
            assert.equal(second.large, null);

            // After clearing cache, resolution is attempted again and positive result is cached
            rpcManager.clearImageCache(9901);
            RichPresence.getExternal = async () => {
                calls += 1;
                return [{ external_asset_path: 'external/abc/ok.png' }];
            };

            const third = await rpcManager.resolveImages(badUrl, '', '111222333', mockClient, 9901);
            assert.equal(calls, 2);
            assert.equal(third.large, 'mp:external/abc/ok.png');

            // Subsequent call hits positive cache
            const fourth = await rpcManager.resolveImages(badUrl, '', '111222333', mockClient, 9901);
            assert.equal(calls, 2);
            assert.equal(fourth.large, 'mp:external/abc/ok.png');
        } finally {
            console.error = origErr;
        }
    });
});
