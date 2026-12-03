'use strict';

require('./helpers/env');
require('./helpers/stubs');

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');

const { getStore, createStore } = require('../utils/jsonStore');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hymnplus-jsonstore-test-'));

after(() => {
    try {
        fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {}
});

function waitFor(predicate, timeoutMs = 2000) {
    return new Promise((resolve, reject) => {
        const started = Date.now();
        const check = () => {
            if (predicate()) return resolve();
            if (Date.now() - started > timeoutMs) return reject(new Error('Timed out waiting for condition'));
            setTimeout(check, 15);
        };
        check();
    });
}

describe('utils/jsonStore', () => {
    it('warns when a subsequent getStore call passes a conflicting debounceMs', () => {
        const filePath = path.join(tmpDir, 'debounce-conflict.json');
        const warnings = [];
        const origWarn = console.warn;
        console.warn = (...args) => warnings.push(args.join(' '));

        try {
            const s1 = getStore(filePath, { defaultValue: () => ({}), debounceMs: 1000 });
            // Same debounceMs or omitted debounceMs must not warn
            const s2 = getStore(filePath, { debounceMs: 1000 });
            const s3 = getStore(filePath);
            assert.equal(s1, s2);
            assert.equal(s1, s3);
            assert.equal(warnings.length, 0);

            // Conflicting debounceMs must warn while returning existing store
            const s4 = getStore(filePath, { debounceMs: 5000 });
            assert.equal(s1, s4);
            assert.equal(warnings.length, 1);
            assert.match(warnings[0], /Conflicting debounceMs/);
            assert.match(warnings[0], /1000ms/);
            assert.match(warnings[0], /5000ms/);

            s1.invalidate();
        } finally {
            console.warn = origWarn;
        }
    });

    it('keeps retrying with slower exponential backoff after maxRetries instead of abandoning dirty state', async () => {
        const blockedTarget = path.join(tmpDir, 'blocked-target.json');
        // Creating a directory at the target file path forces renameSync/write to fail cross-platform.
        fs.mkdirSync(blockedTarget, { recursive: true });

        const writeErrors = [];
        const backoffLogs = [];
        const origError = console.error;
        console.error = (...args) => backoffLogs.push(args.join(' '));

        const store = createStore(blockedTarget, {
            defaultValue: () => ({ ok: false }),
            debounceMs: 10,
            retryMs: 15,
            maxRetries: 2,
            maxBackoffMs: 80,
            onError: (err) => writeErrors.push(err),
        });

        try {
            store.set({ ok: true, count: 42 });
            assert.equal(store.isDirty(), true);

            // Wait until maxRetries is exceeded and at least one backoff retry log is recorded
            await waitFor(() => backoffLogs.some((line) => line.includes('maxRetries (2) reached while dirty')), 1500);
            assert.ok(writeErrors.length >= 3, `expected >=3 failed write attempts, got ${writeErrors.length}`);
            assert.equal(store.isDirty(), true);

            // Remove the blocking directory; the scheduled backoff retry should now succeed automatically
            fs.rmdirSync(blockedTarget);

            await waitFor(() => !store.isDirty(), 1500);
            assert.equal(store.isDirty(), false);
            const written = JSON.parse(fs.readFileSync(blockedTarget, 'utf8'));
            assert.deepEqual(written, { ok: true, count: 42 });
        } finally {
            console.error = origError;
            store.invalidate();
        }
    });
});
