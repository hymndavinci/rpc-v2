/**
 * Smoke test loader command: require semua commands/*.js dan pastikan
 * yang punya `name` juga punya `execute` (menangkap regresi otomatis).
 * Juga memastikan tidak ada nama command ganda dan kontrak MUSIC_COMMANDS
 * (#18) terpenuhi: pause/resume/nowplaying/np/leave bisa di-resolve.
 */
'use strict';

require('./helpers/env');
require('./helpers/stubs');

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadAllCommands, loadWaifuCommands } = require('./helpers/loadCommands');

test('semua file commands/*.js bisa di-require tanpa throw', () => {
    const { files, failures } = loadAllCommands();
    assert.ok(files.length > 100, `expected >100 command files, got ${files.length}`);
    assert.deepEqual(
        failures.map((f) => `${f.file}: ${f.error.message}`),
        [],
        'ada file command yang gagal di-load'
    );
});

test('setiap module dengan `name` juga punya `execute` function', () => {
    const { loaded } = loadAllCommands();
    const bad = loaded
        .filter(({ command }) => command && typeof command.name === 'string')
        .filter(({ command }) => typeof command.execute !== 'function')
        .map(({ file, command }) => `${file} (name=${command.name})`);
    assert.deepEqual(bad, [], 'command tanpa execute');
});

test('tidak ada nama command ganda', () => {
    const { loaded } = loadAllCommands();
    const seen = new Map();
    const dupes = [];
    for (const { file, command } of loaded) {
        if (!command || typeof command.name !== 'string') continue;
        if (seen.has(command.name)) dupes.push(`${command.name}: ${seen.get(command.name)} vs ${file}`);
        else seen.set(command.name, file);
    }
    assert.deepEqual(dupes, [], 'nama command ganda');
});

test('tidak ada alias yang diklaim dua command berbeda', () => {
    const { loaded } = loadAllCommands();
    const seen = new Map();
    const dupes = [];
    for (const { file, command } of loaded) {
        if (!command || !Array.isArray(command.aliases)) continue;
        for (const alias of command.aliases) {
            if (seen.has(alias)) dupes.push(`alias ${alias}: ${seen.get(alias)} vs ${file}`);
            else seen.set(alias, file);
        }
    }
    assert.deepEqual(dupes, [], 'alias ganda');
});

test('command hasil refactor #17 mengekspor antarmuka yang sama', () => {
    const { byName } = loadAllCommands();
    const expected = {
        dl: 'Auto download audio/video dari URL (auto detect)',
        mp3: 'Download audio dari URL',
        mp4: 'Download video dari URL',
        meta: 'Info video tanpa download',
        scrape: 'Scrape teks dari halaman web',
        ss: 'Screenshot halaman web stable + image cache TTL 60s',
    };
    for (const [name, description] of Object.entries(expected)) {
        const entry = byName.get(name);
        assert.ok(entry, `command ${name} tidak ditemukan`);
        assert.equal(entry.command.description, description, `${name}.description berubah`);
        assert.equal(typeof entry.command.execute, 'function', `${name}.execute bukan function`);
    }
    const ss = byName.get('ss').command;
    assert.deepEqual(ss.aliases, ['screenshot', 'webshot', 'capture']);
});

test('kontrak MUSIC_COMMANDS #18: pause/resume/nowplaying/np/leave ada', () => {
    const { byName, loaded } = loadAllCommands();
    const resolvable = new Set(byName.keys());
    for (const { command } of loaded) {
        if (command && Array.isArray(command.aliases)) {
            for (const a of command.aliases) resolvable.add(a);
        }
    }
    for (const name of ['pause', 'resume', 'nowplaying', 'np', 'leave']) {
        assert.ok(resolvable.has(name), `MUSIC_COMMANDS '${name}' tidak bisa di-resolve ke command`);
    }
    assert.deepEqual(byName.get('nowplaying').command.aliases, ['np']);
    // leave mendelegasikan penuh ke left (satu sumber kebenaran di left.js)
    assert.equal(byName.get('leave').command.execute, byName.get('left').command.execute);
});

test('command dinamis waifuManager terdaftar (11)', () => {
    const dynamic = loadWaifuCommands();
    const expected = ['waifu', 'neko', 'hug', 'kiss', 'pat', 'slap', 'kill', 'blowjob', 'hentai', 'anal', 'boobs'];
    assert.equal(dynamic.size, expected.length);
    for (const name of expected) {
        const cmd = dynamic.get(name);
        assert.ok(cmd, `command dinamis ${name} tidak terdaftar`);
        assert.equal(typeof cmd.execute, 'function', `${name}.execute bukan function`);
    }
});

test('_template.js sengaja bukan command', () => {
    const { byName } = loadAllCommands();
    assert.ok(!byName.has('_template') && !byName.has('template') && !byName.has('contoh'),
        '_template.js tidak boleh terdaftar sebagai command');
});
