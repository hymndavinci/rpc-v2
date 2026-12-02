'use strict';

require('./helpers/env');
require('./helpers/stubs');

const test = require('node:test');
const assert = require('node:assert/strict');
const workerClient = require('../utils/workerClient');
const registerWorkerProxyRoutes = require('../dashboard/routes/workerProxy');

function createMockApp() {
    const routes = new Map();
    const register = (method) => (route, handler) => {
        routes.set(`${method} ${route}`, handler);
    };
    return {
        routes,
        get: register('GET'),
        post: register('POST'),
        delete: register('DELETE'),
    };
}

function createMockRes() {
    const res = {
        statusCode: 200,
        body: null,
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(payload) {
            this.body = payload;
            return this;
        },
    };
    return res;
}

test('workerProxy translates upstream 401/403 into 502 so dashboard session never expires', async () => {
    const app = createMockApp();
    registerWorkerProxyRoutes(app);

    const origIsConfigured = workerClient.isConfigured;
    const origGetHealth = workerClient.getHealth;
    const origListJobs = workerClient.listJobs;

    try {
        workerClient.isConfigured = () => true;
        workerClient.getHealth = async () => {
            const err = new Error('Unauthorized');
            err.status = 401;
            throw err;
        };
        workerClient.listJobs = async () => {
            const err = new Error('Embedded worker nonaktif karena SLIM_MODE=1');
            err.status = 503;
            throw err;
        };

        const healthHandler = app.routes.get('GET /api/worker/health');
        const healthRes = createMockRes();
        await healthHandler({ query: {} }, healthRes, (e) => { throw e; });
        assert.equal(healthRes.statusCode, 502);
        assert.equal(healthRes.body.success, false);
        assert.match(healthRes.body.error, /WORKER_SECRET|SLIM_MODE/);

        const jobsHandler = app.routes.get('GET /api/worker/jobs');
        const jobsRes = createMockRes();
        await jobsHandler({ query: {} }, jobsRes, (e) => { throw e; });
        assert.equal(jobsRes.statusCode, 503);
        assert.equal(jobsRes.body.success, false);
        assert.match(jobsRes.body.error, /SLIM_MODE=1/);
    } finally {
        workerClient.isConfigured = origIsConfigured;
        workerClient.getHealth = origGetHealth;
        workerClient.listJobs = origListJobs;
    }
});
