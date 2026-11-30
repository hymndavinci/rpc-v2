/**
 * Test helper bersama report.js (#32b) — satu-satunya sumber kebenaran
 * format + ringkasan worker untuk report dan stats.
 */
'use strict';

require('./helpers/env');
require('./helpers/stubs');

const test = require('node:test');
const assert = require('node:assert/strict');

const report = require('../commands/report');

test('report mengekspor helper bersama', () => {
    for (const key of ['codeBlock', 'bytes', 'duration', 'percent', 'getWorkerSummary', 'getSystemSnapshot', 'getClientSnapshot']) {
        assert.equal(typeof report[key], 'function', `report.${key}`);
    }
});

test('bytes / duration / percent', () => {
    assert.equal(report.bytes(0), '0 B');
    assert.equal(report.bytes(1536), '1.50 KB');
    assert.equal(report.bytes(1048576), '1.00 MB');
    assert.equal(report.duration(90), '1m 30s');
    assert.equal(report.duration(90061), '1d 1h 1m');
    assert.equal(report.duration(90000, 'ms'), '1m 30s'); // unit ms dipakai stats.js
    assert.equal(report.percent(1, 4), '25.0%');
    assert.equal(report.percent(1, 0), '0%');
});

test('codeBlock memotong di 1900 karakter', () => {
    const out = report.codeBlock('x'.repeat(5000));
    assert.ok(out.startsWith('```txt\n'));
    assert.ok(out.length <= 1900 + 20);
});

test('stats.js memakai helper report (tidak punya salinan sendiri)', () => {
    const fs = require('node:fs');
    const src = fs.readFileSync(require.resolve('../commands/stats'), 'utf8');
    assert.ok(src.includes("require('./report')"), 'stats.js harus require report.js');
    assert.ok(!src.includes('function bytes('), 'stats.js masih punya salinan bytes()');
    assert.ok(!src.includes('function percent('), 'stats.js masih punya salinan percent()');
    assert.ok(!src.includes('function codeBlock('), 'stats.js masih punya salinan codeBlock()');
    assert.ok(!src.includes('getWorkerInfo('), 'stats.js masih memakai getWorkerInfo lokal');
});
