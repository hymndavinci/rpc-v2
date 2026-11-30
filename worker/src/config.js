/**
 * Embedded worker config for SV1.
 * Worker API is mounted inside dashboard at /worker-api.
 */
const path = require('path');
// PORT terpusat via utils/config.js (#27e) — satu default (2105) untuk
// seluruh backend, bukan `|| 2105` tersebar di tiap file.
const { PORT: dashboardPort } = require('../../utils/config');
const publicBase = (
    process.env.WORKER_PUBLIC_URL ||
    process.env.PUBLIC_URL ||
    `http://127.0.0.1:${dashboardPort}/worker-api`
).replace(/\/$/, '');

// Fail-closed (H2): tanpa WORKER_SECRET, worker API tidak boleh jalan dengan
// kunci default yang bisa ditebak. Deployment yang lupa set env gagal start
// dengan pesan jelas — itu yang diinginkan.
const WORKER_SECRET = process.env.WORKER_SECRET || '';
if (!WORKER_SECRET) {
    throw new Error(
        '[worker/config] WORKER_SECRET belum diset di environment (.env). '
        + 'Set nilai rahasia yang unik (mis. hasil `openssl rand -hex 32`) lalu restart. '
        + 'Worker tidak akan start tanpa ini.'
    );
}

module.exports = {
    PORT: dashboardPort,
    PUBLIC_URL: publicBase,
    WORKER_SECRET,
    MAX_CONCURRENT: Number(process.env.MAX_CONCURRENT_JOBS || 2),
    JOB_TIMEOUT_MS: Number(process.env.JOB_TIMEOUT_MS || 900_000),
    CLEANUP_AFTER_MS: Number(process.env.CLEANUP_AFTER_MS || 86_400_000),
    MAX_FILE_SIZE_MB: Number(process.env.MAX_FILE_SIZE_MB || 500),
    WEBHOOK_CALLBACK_URL: process.env.WEBHOOK_CALLBACK_URL || '',
    RATE_LIMIT_WINDOW_MS: Number(process.env.RATE_LIMIT_WINDOW_MS || 60_000),
    RATE_LIMIT_MAX: Number(process.env.RATE_LIMIT_MAX || 60),
    OUTPUT_DIR: path.join(__dirname, '..', 'outputs'),
};
