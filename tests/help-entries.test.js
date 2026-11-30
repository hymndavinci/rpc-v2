/**
 * Verifikasi help.js: setiap entri !command di PAGES harus merujuk command
 * yang benar-benar ada (file, alias, atau command dinamis waifuManager).
 */
'use strict';

require('./helpers/env');
require('./helpers/stubs');

const test = require('node:test');
const assert = require('node:assert/strict');
const { loadAllCommands, loadWaifuCommands } = require('./helpers/loadCommands');

function knownCommands() {
    const { loaded } = loadAllCommands();
    const known = new Set();
    for (const { command } of loaded) {
        if (!command || typeof command.name !== 'string') continue;
        known.add(command.name);
        if (Array.isArray(command.aliases)) {
            for (const a of command.aliases) known.add(a);
        }
    }
    for (const name of loadWaifuCommands().keys()) known.add(name);
    return known;
}

// Ambil token command dari satu baris help, mis:
//   '!mp3/mp4/dl <url>'        -> [mp3, mp4, dl]
//   '!hug / pat / slap'        -> [hug, pat, slap]
//   '!fav add|list|remove'     -> [fav]
//   '!backup clean 5'          -> [backup]
function tokensFromRow(rowText) {
    const withoutPrefix = String(rowText).replace(/^!/, '');
    const tokens = [];
    for (const segment of withoutPrefix.split(' / ')) {
        const firstWord = segment.trim().split(/\s+/)[0] || '';
        for (const t of firstWord.split('/')) {
            if (t) tokens.push(t);
        }
    }
    return tokens;
}

test('semua entri command di help.js merujuk command yang ada', () => {
    const help = require('../commands/help.js');
    const known = knownCommands();
    const missing = [];

    for (const [pageKey, page] of Object.entries(help.PAGES)) {
        // Halaman rpc berisi placeholder {ping} dkk, bukan command.
        if (pageKey === 'rpc') continue;
        for (const row of page.rows('!')) {
            const cmdText = row[0];
            if (!cmdText || !cmdText.startsWith('!')) continue;
            for (const token of tokensFromRow(cmdText)) {
                if (!known.has(token)) {
                    missing.push(`[${pageKey}] ${cmdText} -> '${token}' tidak ada`);
                }
            }
        }
    }

    assert.deepEqual(missing, [], 'entri help fiktif');
});

test('entri fiktif lama sudah tidak ada di help.js', () => {
    const help = require('../commands/help.js');
    const allRows = [];
    for (const [pageKey, page] of Object.entries(help.PAGES)) {
        if (pageKey === 'rpc') continue;
        for (const row of page.rows('!')) allRows.push(String(row[0] || ''));
    }
    const joined = allRows.join('\n');
    for (const dead of ['!calculator', '!currency', '!ip ', '!afk', '!rpc', '!reaction', '!auto-msg', '!timed-msg', '!clipboard', '!welcomer', '!qr setup']) {
        assert.ok(!joined.includes(dead), `entri fiktif masih ada: ${dead}`);
    }
    // ...tapi footer auto page tetap mengarahkan user ke dashboard.
    const autoFooter = (help.PAGES.auto.footer || []).join(' ');
    assert.match(autoFooter, /dashboard only/);
});

test('footer backup tidak lagi mengklaim docs/ yang tidak ada', () => {
    const help = require('../commands/help.js');
    const footer = (help.PAGES.backup.footer || []).join(' ');
    assert.ok(!footer.includes('docs/'), 'footer backup masih menyebut docs/');
    assert.match(footer, /commands\//);
});
