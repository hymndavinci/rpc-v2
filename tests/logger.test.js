'use strict';

require('./helpers/env');
require('./helpers/stubs');

const http = require('node:http');
const { describe, it, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const logger = require('../logger');

const prevWebhook = process.env.WEBHOOK;

afterEach(() => {
    logger._logQueue.length = 0;
    if (prevWebhook === undefined) delete process.env.WEBHOOK;
    else process.env.WEBHOOK = prevWebhook;
});

function startMockWebhookServer(handler) {
    return new Promise((resolve) => {
        const server = http.createServer(handler);
        server.listen(0, '127.0.0.1', () => {
            const addr = server.address();
            resolve({
                server,
                url: `http://127.0.0.1:${addr.port}/webhook`,
            });
        });
    });
}

describe('logger', () => {
    it('redacts Discord webhooks, tokens, API keys, headers, and credentials', () => {
        const webhook = 'https://discord.com/api/webhooks/123456789012345678/AbCdEfGhIjKlMnOpQrStUvWxYz';
        assert.equal(logger.redactSecrets(`posted to ${webhook}`), 'posted to [REDACTED DISCORD WEBHOOK URL]');

        const mfaToken = 'mfa.' + 'A'.repeat(84);
        assert.equal(logger.redactSecrets(`leak ${mfaToken}`), 'leak [REDACTED DISCORD TOKEN]');

        const stdToken = `${'A'.repeat(24)}.${'B'.repeat(6)}.${'C'.repeat(27)}`;
        assert.equal(logger.redactSecrets(`token is ${stdToken}`), 'token is [REDACTED DISCORD TOKEN]');

        const openAiKey = 'sk-' + 'x'.repeat(24);
        const hfKey = 'hf_' + 'y'.repeat(24);
        assert.equal(logger.redactSecrets(`${openAiKey} ${hfKey}`), '[REDACTED API KEY] [REDACTED API KEY]');

        assert.equal(
            logger.redactSecrets('Authorization: Bearer superSecretBearerToken123'),
            'Authorization: [REDACTED]'
        );
        assert.equal(
            logger.redactSecrets('x-worker-key: my-secret-worker-key'),
            'x-worker-key: [REDACTED]'
        );
        assert.equal(
            logger.redactSecrets('password=myTopSecretPassword&api_key=abc123456'),
            'password=[REDACTED]&api_key=[REDACTED]'
        );
    });

    it('drains multiple queued batches within the timeout budget on flushLogQueue()', async () => {
        const receivedBatches = [];
        const { server, url } = await startMockWebhookServer((req, res) => {
            let body = '';
            req.on('data', (chunk) => { body += chunk; });
            req.on('end', () => {
                receivedBatches.push(JSON.parse(body));
                res.writeHead(204);
                res.end();
            });
        });

        try {
            process.env.WEBHOOK = url;
            logger._logQueue.length = 0;

            // Enqueue 23 distinct entries -> requires 3 batches (10 + 10 + 3 embeds)
            for (let i = 1; i <= 23; i++) {
                logger._enqueueLog('log', `shutdown log entry #${i}`);
            }
            assert.equal(logger._logQueue.length, 23);

            await logger.flushLogQueue({ timeoutMs: 2500 });

            assert.equal(logger._logQueue.length, 0);
            assert.equal(receivedBatches.length, 3);
            const totalEmbeds = receivedBatches.reduce((sum, b) => sum + b.embeds.length, 0);
            assert.equal(totalEmbeds, 23);
        } finally {
            await new Promise((resolve) => server.close(resolve));
        }
    });

    it('stops draining early when webhook responds with HTTP 429', async () => {
        let requests = 0;
        const { server, url } = await startMockWebhookServer((req, res) => {
            requests += 1;
            req.resume();
            res.writeHead(429);
            res.end();
        });

        try {
            process.env.WEBHOOK = url;
            logger._logQueue.length = 0;

            for (let i = 1; i <= 15; i++) {
                logger._enqueueLog('warn', `rate limited log #${i}`);
            }

            await logger.flushLogQueue({ timeoutMs: 2500 });

            // Should stop after the first 429 batch instead of hammering the remaining batch
            assert.equal(requests, 1);
            assert.equal(logger._logQueue.length, 5);
        } finally {
            await new Promise((resolve) => server.close(resolve));
        }
    });
});
