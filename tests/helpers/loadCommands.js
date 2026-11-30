/**
 * tests/helpers/loadCommands.js — muat semua commands/*.js seperti loader
 * index.js, tapi mengumpulkan kegagalan alih-alih hanya me-log.
 *
 * Prasyarat: require './env' dan './stubs' dulu di file test.
 */
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const COMMANDS_DIR = path.join(__dirname, '..', '..', 'commands');

function loadAllCommands() {
    const files = fs.readdirSync(COMMANDS_DIR).filter((f) => f.endsWith('.js'));
    const loaded = []; // { file, command }
    const failures = []; // { file, error }

    for (const file of files) {
        try {
            const command = require(path.join(COMMANDS_DIR, file));
            loaded.push({ file, command });
        } catch (error) {
            failures.push({ file, error });
        }
    }

    const byName = new Map();
    for (const { file, command } of loaded) {
        if (command && typeof command.name === 'string') {
            if (!byName.has(command.name)) byName.set(command.name, { file, command });
        }
    }

    return { files, loaded, failures, byName };
}

/**
 * Command dinamis waifuManager: didaftarkan saat runtime via initialize(),
 * bukan sebagai file. Fake client cukup punya Map commands.
 */
function loadWaifuCommands() {
    const waifuManager = require(path.join(COMMANDS_DIR, 'waifuManager.js'));
    const fakeClient = { commands: new Map() };
    waifuManager.initialize(fakeClient);
    return fakeClient.commands; // Map<name, command>
}

module.exports = { loadAllCommands, loadWaifuCommands, COMMANDS_DIR };
