/**
 * Test klaster upload (#32a): mirror mendelegasikan ke factory reupload,
 * catbox/gofile/pixeldrain memakai template tunggal.
 */
'use strict';

require('./helpers/env');
require('./helpers/stubs');

const test = require('node:test');
const assert = require('node:assert/strict');

const reupload = require('../commands/reupload');
const mirror = require('../commands/mirror');
const catbox = require('../commands/catbox');
const gofile = require('../commands/gofile');
const pixeldrain = require('../commands/pixeldrain');

test('reupload mengekspor factory klaster', () => {
    assert.equal(typeof reupload.createMirrorCommand, 'function');
    assert.equal(typeof reupload.createSingleUploadCommand, 'function');
    assert.equal(reupload.name, 'reupload');
    assert.deepEqual(reupload.aliases, ['reup', 'remirror']);
});

test('mirror tetap ada sebagai command (alias reupload)', () => {
    assert.equal(mirror.name, 'mirror');
    assert.deepEqual(mirror.aliases, ['mirr']);
    assert.equal(mirror.autoDeleteInput, true);
    assert.equal(typeof mirror.execute, 'function');
    assert.equal(typeof mirror.run, 'function');
});

test('mirror tanpa argumen menampilkan usage (perilaku lama dipertahankan)', async () => {
    const sent = [];
    const message = { channel: { send: async (t) => { sent.push(t); return {}; } } };
    await mirror.execute(message, []);
    assert.match(sent.join('\n'), /Usage/);
    assert.match(sent.join('\n'), /\.mirror <url file>/);
});

test('catbox/gofile/pixeldrain: nama + alias + execute', () => {
    assert.equal(catbox.name, 'catbox');
    assert.deepEqual(catbox.aliases, ['catupload']);
    assert.equal(gofile.name, 'gofile');
    assert.deepEqual(gofile.aliases, ['goupload']);
    assert.equal(pixeldrain.name, 'pixeldrain');
    assert.deepEqual(pixeldrain.aliases, ['pd', 'pix']);
    for (const cmd of [catbox, gofile, pixeldrain]) {
        assert.equal(typeof cmd.execute, 'function');
        assert.equal(cmd.autoDeleteInput, true);
    }
});
