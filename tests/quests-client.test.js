/**
 * Test injeksi QuestManager di quests/client.js (#32f).
 * fetchQuests diuji via prototype (tanpa konstruksi ClientQuest penuh —
 * konstruktor butuh @discordjs/* asli) dengan rest + QuestManager palsu.
 */
'use strict';

require('./helpers/env');
require('./helpers/stubs');

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const { ClientQuest } = require('../quests/client');

test('fetchQuests memakai QuestManager yang diinjeksikan', async () => {
    // Objek polos (bukan instance) — fetchQuests hanya butuh this.QuestManager
    // + this.rest, dan konstruktor penuh butuh @discordjs/* asli.
    const fake = {
        QuestManager: {
            fromResponse: (client, response) => ({ built: true, client, response }),
        },
        rest: { get: async (path) => { assert.equal(path, '/quests/@me'); return { quests: [1] }; } },
    };

    const manager = await ClientQuest.prototype.fetchQuests.call(fake);
    assert.equal(manager.built, true);
    assert.equal(fake.questManager, manager);
});

test('fetchQuests throw jelas bila QuestManager tidak diinjeksikan', async () => {
    const fake = { QuestManager: null, rest: { get: async () => ({}) } };
    await assert.rejects(
        ClientQuest.prototype.fetchQuests.call(fake),
        /dibuat tanpa QuestManager/
    );
});

test('client.js tidak lagi me-require questManager (tanpa lazy require)', () => {
    const src = fs.readFileSync(require.resolve('../quests/client'), 'utf8');
    assert.ok(!src.includes("require('./questManager')"), 'masih ada require questManager');
    assert.ok(src.includes('deps.QuestManager'), 'injeksi konstruktor hilang');
});
