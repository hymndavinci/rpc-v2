/**
 * tests/helpers/env.js — environment dummy untuk test.
 *
 * WAJIB di-require PALING AWAL di setiap file test, sebelum require modul
 * proyek apa pun. Beberapa modul fail-closed bila env kosong (WORKER_SECRET)
 * atau keluar proses bila token tidak ada — nilai dummy ini mencegah itu.
 *
 * Nilai di sini DUMMY dan tidak pernah menyentuh .env asli maupun Discord.
 * Hanya mengisi bila belum diset (jangan menimpa nilai dari CI).
 */
'use strict';

const DUMMY_ENV = {
    NODE_ENV: 'test',
    WORKER_SECRET: 'dummy-test-secret',
    APP_PASS: 'dummy-app-pass',
    APP_USER: 'dummy-admin',
    TOKEN_1: 'dummy-token-1',
    PREFIX: '!',
    HF_TOKEN: 'dummy-hf-token',
    AI_API: 'dummy-ai-key',
    LAVALINK_PASSWORD: 'dummy-lavalink-password',
    // PORT sengaja TIDAK diset — tests/config.test.js memverifikasi default 2105.
};

for (const [key, value] of Object.entries(DUMMY_ENV)) {
    if (process.env[key] == null || process.env[key] === '') {
        process.env[key] = value;
    }
}

module.exports = DUMMY_ENV;
