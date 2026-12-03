'use strict';

require('./helpers/env');
require('./helpers/stubs');

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { describe, it, after } = require('node:test');
const assert = require('node:assert/strict');

// Isolate farming test persistence inside os.tmpdir() so tests never pollute real data/.
const REAL_DATA_DIR = path.resolve(__dirname, '..', 'data');
const TMP_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'hymnplus-farming-test-'));
const jsonStore = require('../utils/jsonStore');
const origGetStore = jsonStore.getStore;
const redirectedStores = new Set();

jsonStore.getStore = function redirectedGetStore(filePath, options) {
    const resolved = path.resolve(filePath);
    if (
        path.dirname(resolved) === REAL_DATA_DIR &&
        /^(?:fisher|owo)_\d+\.json$/.test(path.basename(resolved))
    ) {
        const store = origGetStore(path.join(TMP_DATA_DIR, path.basename(resolved)), options);
        redirectedStores.add(store);
        return store;
    }
    return origGetStore(filePath, options);
};

const {
    DEFAULT_BREAK_CONFIG,
    normalizeBreakConfig,
    formatDuration,
    parseOffsetMinutes,
    BreakScheduler,
} = require('../farming/breakScheduler');
const {
    manager: fisherSingleton,
    FisherManager,
    VIRTUAL_FISHER_ID,
    normalizeRawGatewayMessage,
} = require('../farming/fisherManager');
const {
    manager: owoSingleton,
    OwoManager,
    OWO_BOT_ID,
} = require('../farming/owoManager');
const {
    OCR_ENGINES,
    normalizeCaptchaCode,
    extractCaptchaCodeFromText,
    voteCaptchaCodes,
    parseOcrPayload,
} = require('../farming/captchaSolver');
const farmingRoutes = require('../dashboard/farming.routes');

const TEST_ACCOUNT_NUMS = [9101, 9102, 9103, 9104, 9105, 9106, 9107, 9108, 9109, 9110, 9111, 9112, 9113, 9114, 9115, 9116, 9117, 9118, 9119, 9120];

const createdManagers = [fisherSingleton, owoSingleton];

function cleanupTestData() {
    for (const mgr of createdManagers) {
        try { mgr.stopAll(); } catch {}
    }
    for (const store of redirectedStores) {
        try { store.invalidate(); } catch {}
    }
    redirectedStores.clear();
    for (const accNum of TEST_ACCOUNT_NUMS) {
        for (const mgr of createdManagers) {
            if (typeof mgr._getStore === 'function') {
                try { mgr._getStore(accNum).invalidate(); } catch {}
            }
        }
    }
    jsonStore.getStore = origGetStore;
    try {
        fs.rmSync(TMP_DATA_DIR, { recursive: true, force: true });
    } catch {}
}

after(() => {
    cleanupTestData();
});

function mountFarmingRoutes() {
    const gets = new Map();
    const posts = new Map();
    const app = {
        get(route, handler) { gets.set(route, handler); },
        post(route, handler) { posts.set(route, handler); },
    };
    farmingRoutes(app, {});
    return { gets, posts };
}

function mockRes() {
    const res = { statusCode: 200, body: null };
    res.status = (code) => { res.statusCode = code; return res; };
    res.json = (body) => { res.body = body; return res; };
    return res;
}

function waitFor(predicate, timeoutMs = 4000, label = 'condition') {
    return new Promise((resolve, reject) => {
        const started = Date.now();
        const check = () => {
            let ok = false;
            try { ok = Boolean(predicate()); } catch { ok = false; }
            if (ok) return resolve();
            if (Date.now() - started > timeoutMs) {
                return reject(new Error(`Timed out waiting for ${label}`));
            }
            setTimeout(check, 20);
        };
        check();
    });
}

function makeMockClient({ userId = '123456789012345678', username = 'tester' } = {}) {
    const slashCalls = [];
    const sendCalls = [];

    const textChannel = {
        id: '111111111111111111',
        name: 'farming-room',
        type: 'GUILD_TEXT',
        position: 2,
        parentId: '999999999999999999',
        parent: { name: 'Games' },
        async sendSlash(botId, cmd, ...args) {
            slashCalls.push({ botId, cmd, args });
            return { id: `slash-${slashCalls.length}` };
        },
        async send(content) {
            sendCalls.push(content);
            return { id: `msg-${sendCalls.length}`, content };
        },
    };

    const newsChannel = {
        id: '222222222222222222',
        name: 'announcements',
        type: 'GUILD_NEWS',
        position: 1,
        parentId: null,
        parent: null,
        async sendSlash(botId, cmd, ...args) {
            slashCalls.push({ botId, cmd, args });
            return { id: `slash-${slashCalls.length}` };
        },
        async send(content) {
            sendCalls.push(content);
            return { id: `msg-${sendCalls.length}`, content };
        },
    };

    const numericTextChannel = {
        id: '333333333333333333',
        name: 'bot-spam',
        type: 0,
        position: 0,
        parentId: '999999999999999999',
        async sendSlash(botId, cmd, ...args) {
            slashCalls.push({ botId, cmd, args });
            return { id: `slash-${slashCalls.length}` };
        },
        async send(content) {
            sendCalls.push(content);
            return { id: `msg-${sendCalls.length}`, content };
        },
    };

    const numericNewsChannel = {
        id: '444444444444444444',
        name: 'updates',
        type: 5,
        position: 3,
        parentId: null,
    };

    const voiceChannel = {
        id: '555555555555555555',
        name: 'Lounge VC',
        type: 'GUILD_VOICE',
        position: 0,
    };

    const categoryChannel = {
        id: '999999999999999999',
        name: 'Games',
        type: 'GUILD_CATEGORY',
        position: 0,
    };

    const guildChannels = new Map([
        [textChannel.id, textChannel],
        [newsChannel.id, newsChannel],
        [numericTextChannel.id, numericTextChannel],
        [numericNewsChannel.id, numericNewsChannel],
        [voiceChannel.id, voiceChannel],
        [categoryChannel.id, categoryChannel],
    ]);

    const guilds = new Map([
        ['900000000000000002', {
            id: '900000000000000002',
            name: 'Zeta Server',
            iconURL: () => 'https://cdn.discordapp.com/icons/zeta.png',
            channels: { cache: guildChannels },
        }],
        ['900000000000000001', {
            id: '900000000000000001',
            name: 'Alpha Server',
            iconURL: () => null,
            channels: { cache: new Map() },
        }],
    ]);

    const client = {
        user: {
            id: userId,
            username,
            globalName: username,
            displayName: username,
        },
        guilds: { cache: guilds },
        channels: {
            cache: guildChannels,
            async fetch(id) {
                return guildChannels.get(id) || null;
            },
        },
        _slashCalls: slashCalls,
        _sendCalls: sendCalls,
        _textChannel: textChannel,
    };

    return client;
}

// ── BreakScheduler ───────────────────────────────────────────────────────────

describe('BreakScheduler', () => {
    it('normalizes defaults and clamps invalid values', () => {
        const def = normalizeBreakConfig();
        assert.deepEqual(def, DEFAULT_BREAK_CONFIG);

        const clamped = normalizeBreakConfig({
            enabled: true,
            workMin: 50,
            workMax: 10, // must clamp up to >= workMin
            restMin: 0,  // clamps to 1
            restMax: 9999, // clamps to 720
            longBreakEvery: -5, // clamps to 0
            quietStart: 'off',
            quietEnd: 'none',
            quietJitterMin: 999, // clamps to 180
            timezone: ' +7 ',
        });
        assert.equal(clamped.workMin, 50);
        assert.equal(clamped.workMax, 50);
        assert.equal(clamped.restMin, 1);
        assert.equal(clamped.restMax, 720);
        assert.equal(clamped.longBreakEvery, 0);
        assert.equal(clamped.quietStart, '');
        assert.equal(clamped.quietEnd, '');
        assert.equal(clamped.quietJitterMin, 180);
        assert.equal(clamped.timezone, '+7');
        assert.equal(formatDuration(3665_000), '1h 01m');
        assert.equal(formatDuration(95_000), '1m 35s');
    });

    it('parses +7 timezone and evaluates overnight quiet hours accurately', () => {
        assert.equal(parseOffsetMinutes('+7'), 420);
        assert.equal(parseOffsetMinutes('UTC+7'), 420);
        assert.equal(parseOffsetMinutes('-5'), -300);

        const sched = new BreakScheduler({
            enabled: true,
            workMin: 120,
            workMax: 120,
            quietStart: '23:30',
            quietEnd: '06:30',
            quietJitterMin: 0,
            timezone: '+7',
        });

        // 2026-06-15 01:00:00+07:00 == 2026-06-14 18:00:00Z (inside overnight quiet window)
        const insideAt = Date.UTC(2026, 5, 14, 18, 0, 0);
        const inside = sched.quietHoursRemaining(insideAt);
        assert.ok(inside.remainingMs > 0);
        // Should wake at 06:30+07:00 == 23:30Z -> 5.5 hours remaining
        assert.equal(inside.remainingMs, 5.5 * 60 * 60 * 1000);
        assert.equal(inside.wakeAt, Date.UTC(2026, 5, 14, 23, 30, 0));

        // 2026-06-15 10:00:00+07:00 == 2026-06-15 03:00:00Z (outside quiet window)
        const outsideAt = Date.UTC(2026, 5, 15, 3, 0, 0);
        const outside = sched.quietHoursRemaining(outsideAt);
        assert.equal(outside.remainingMs, 0);
        assert.equal(outside.wakeAt, 0);
    });

    it('supports daytime quiet hours window', () => {
        const sched = new BreakScheduler({
            enabled: true,
            workMin: 120,
            workMax: 120,
            quietStart: '12:00',
            quietEnd: '14:00',
            quietJitterMin: 0,
            timezone: '+7',
        });

        // 13:00+07:00 == 06:00Z -> 1 hour remaining
        const insideAt = Date.UTC(2026, 5, 15, 6, 0, 0);
        const inside = sched.quietHoursRemaining(insideAt);
        assert.equal(inside.remainingMs, 60 * 60 * 1000);

        // 15:00+07:00 == 08:00Z -> outside
        const outsideAt = Date.UTC(2026, 5, 15, 8, 0, 0);
        assert.equal(sched.quietHoursRemaining(outsideAt).remainingMs, 0);
    });

    it('uses deterministic daily jitter per dayOrdinal and bounds jitter to < window/3', () => {
        const sched = new BreakScheduler({
            enabled: true,
            quietStart: '12:00',
            quietEnd: '13:00', // 60 min window -> maxAllowedJitter = 19
            quietJitterMin: 60,
            timezone: 'UTC',
        });
        sched._jitterSalt = 424242;
        sched._dailyJitterCache.clear();

        const dayOrdinal = 20500;
        const first = sched._dailyJitter(dayOrdinal, 19);
        sched._dailyJitterCache.clear();
        const second = sched._dailyJitter(dayOrdinal, 19);

        assert.deepEqual(first, second);
        assert.ok(first[0] >= -19 && first[0] <= 19);
        assert.ok(first[1] >= -19 && first[1] <= 19);
    });

    it('triggers periodic breaks and long breaks at longBreakEvery intervals', () => {
        const events = [];
        const sched = new BreakScheduler(
            {
                enabled: true,
                workMin: 10,
                workMax: 10,
                restMin: 2,
                restMax: 2,
                longBreakEvery: 2,
                longRestMin: 15,
                longRestMax: 15,
                quietStart: '',
                quietEnd: '',
            },
            {
                onBreakStart: (info) => events.push({ kind: 'start', ...info }),
                onBreakEnd: (info) => events.push({ kind: 'end', ...info }),
            },
        );

        const t0 = Date.UTC(2026, 5, 15, 10, 0, 0);
        sched.reset(t0);

        // Before work interval finishes
        const before = sched.check(t0 + 5 * 60_000);
        assert.equal(before.onBreak, false);
        assert.equal(before.nextBreakInMs, 5 * 60_000);

        // Break #1 (short, 2 min)
        const b1Start = t0 + 10 * 60_000;
        const b1 = sched.check(b1Start);
        assert.equal(b1.onBreak, true);
        assert.equal(b1.reason, 'Scheduled break');
        assert.equal(b1.remainingMs, 2 * 60_000);

        // Finish Break #1
        const b1End = b1Start + 2 * 60_000;
        const afterB1 = sched.check(b1End);
        assert.equal(afterB1.onBreak, false);
        assert.equal(afterB1.endedNow, true);

        // Break #2 (long, 15 min because longBreakEvery === 2)
        const b2Start = b1End + 10 * 60_000;
        const b2 = sched.check(b2Start);
        assert.equal(b2.onBreak, true);
        assert.equal(b2.reason, 'Long break');
        assert.equal(b2.remainingMs, 15 * 60_000);

        assert.equal(events.filter((e) => e.kind === 'start').length, 2);
        assert.equal(events.filter((e) => e.kind === 'end').length, 1);
    });

    it('shifts work timer across onPauseStart and onPauseEnd', () => {
        const sched = new BreakScheduler({
            enabled: true,
            workMin: 10,
            workMax: 10,
            restMin: 2,
            restMax: 2,
            quietStart: '',
            quietEnd: '',
        });

        const t0 = Date.UTC(2026, 5, 15, 10, 0, 0);
        sched.reset(t0);

        // Pause after 4 min of work, stay paused for 20 min
        sched.onPauseStart(t0 + 4 * 60_000);
        sched.onPauseEnd(t0 + 24 * 60_000);

        // At t0 + 28 min (only 8 min of active work), should NOT be on break yet
        const checkMid = sched.check(t0 + 28 * 60_000);
        assert.equal(checkMid.onBreak, false);
        assert.equal(checkMid.nextBreakInMs, 2 * 60_000);

        // At t0 + 30 min (10 min of active work), break starts
        const checkDue = sched.check(t0 + 30 * 60_000);
        assert.equal(checkDue.onBreak, true);
    });

    it('applies quietOverrideUntil on skipBreak so quiet hours do not immediately re-trigger', () => {
        const sched = new BreakScheduler({
            enabled: true,
            workMin: 60,
            workMax: 60,
            quietStart: '23:00',
            quietEnd: '06:00',
            quietJitterMin: 0,
            timezone: 'UTC',
        });

        const t0 = Date.UTC(2026, 5, 15, 23, 30, 0);
        sched.reset(t0);

        const entered = sched.check(t0);
        assert.equal(entered.onBreak, true);
        assert.ok(entered.reason.includes('Quiet hours'));

        const skipped = sched.skipBreak(t0 + 5000);
        assert.equal(skipped, true);
        assert.equal(sched.onBreak, false);

        // Still inside 23:00-06:00 window, must NOT re-enter quiet hours because of override
        const recheck = sched.check(t0 + 10_000);
        assert.equal(recheck.onBreak, false);

        // Second skipBreak when not on break returns false
        assert.equal(sched.skipBreak(t0 + 15_000), false);
    });
});

// ── captchaSolver ────────────────────────────────────────────────────────────

describe('captchaSolver', () => {
    it('uses only OCR.SPACE engines that exist (engine 5 is rejected by the API)', () => {
        assert.deepEqual(OCR_ENGINES, [2, 1, 3]);
        assert.ok(!OCR_ENGINES.includes(5));
    });

    it('normalizes OCR text and filters invalid lengths', () => {
        assert.equal(normalizeCaptchaCode('A7 K3'), 'A7K3');
        assert.equal(normalizeCaptchaCode('  x9b2\n'), 'x9b2');
        assert.equal(normalizeCaptchaCode('abc'), null);
        assert.equal(normalizeCaptchaCode('abcdefg'), null);
        assert.equal(normalizeCaptchaCode(''), null);
        assert.equal(normalizeCaptchaCode(null), null);
    });

    it('votes codes case-insensitively and keeps the most frequent first', () => {
        const codes = voteCaptchaCodes([
            { code: 'a7k3' },
            { code: 'A7K3', weight: 1.2 },
            { code: 'B2x9' },
        ]);
        assert.equal(codes[0].toUpperCase(), 'A7K3');
        assert.equal(codes.length, 2);
    });

    it('extracts the case-sensitive captcha code from Virtual Fisher text captcha', () => {
        const real = [
            '### Anti-bot',
            '/verify <result>',
            'Code: **sQ6L**',
            'Please use **/verify ``sQ6L``** to continue playing.',
            '-# Note: This captcha gets sent to all users periodically, regardless of level.',
        ].join('\n');
        assert.equal(extractCaptchaCodeFromText(real), 'sQ6L');

        assert.equal(
            extractCaptchaCodeFromText('Please use `/verify `f9cW`` to continue playing.'),
            'f9cW',
        );
        assert.equal(extractCaptchaCodeFromText('Code: Xy12'), 'Xy12');
        // Bukan kode captcha
        assert.equal(
            extractCaptchaCodeFromText('If the code is unreadable, you can use the /verify regen command.'),
            null,
        );
        assert.equal(extractCaptchaCodeFromText('/verify <result>'), null);
        assert.equal(extractCaptchaCodeFromText('Please verify that you are human using /verify.'), null);
        assert.equal(extractCaptchaCodeFromText('Code: abc'), null);
        assert.equal(extractCaptchaCodeFromText(''), null);
        assert.equal(extractCaptchaCodeFromText(null), null);
    });

    it('parses API payloads without throwing on errors or empty results', () => {
        assert.deepEqual(parseOcrPayload({ error: 'E204: Invalid OCREngine value: 5.' }), {
            ok: false,
            reason: 'E204: Invalid OCREngine value: 5.',
            texts: [],
        });
        assert.deepEqual(parseOcrPayload({ OCRExitCode: 1, ParsedResults: [{ ParsedText: 'A7K3' }] }).texts, ['A7K3']);
        assert.deepEqual(parseOcrPayload({ OCRExitCode: 3, ParsedResults: [] }).ok, false);
        assert.deepEqual(parseOcrPayload(null).ok, false);
    });
});

// ── FisherManager ────────────────────────────────────────────────────────────

describe('FisherManager', () => {
    it('saves/loads config and runs start -> pause -> resume -> stop lifecycle', () => {
        const mgr = new FisherManager();
        createdManagers.push(mgr);
        const acc = 9101;
        const client = makeMockClient();

        // Start without channelId fails cleanly
        const failStart = mgr.start(acc, client);
        assert.equal(failStart.ok, false);

        // Save config with nested breakConfig merge
        const saved = mgr.saveConfig(acc, {
            guildId: '900000000000000002',
            channelId: '111111111111111111',
            cooldownSec: 4.5,
            autoSell: true,
            breakConfig: { enabled: false },
        });
        assert.equal(saved.channelId, '111111111111111111');
        assert.equal(saved.cooldownSec, 4.5);
        assert.equal(saved.autoSell, true);
        assert.equal(saved.breakConfig.enabled, false);
        assert.equal(mgr.loadConfig(acc).cooldownSec, 4.5);

        // Start
        const started = mgr.start(acc, client);
        assert.equal(started.ok, true);
        assert.equal(mgr.getStatus(acc, client).runtime.status, 'RUNNING');

        // Pause
        const paused = mgr.pause(acc);
        assert.equal(paused.ok, true);
        assert.equal(mgr.getStatus(acc, client).runtime.status, 'PAUSED');

        // Resume
        const resumed = mgr.resume(acc, client);
        assert.equal(resumed.ok, true);
        assert.equal(mgr.getStatus(acc, client).runtime.status, 'RUNNING');

        // Stop
        const stopped = mgr.stop(acc);
        assert.equal(stopped.ok, true);
        assert.equal(mgr.getStatus(acc, client).runtime.status, 'STOPPED');
    });

    it('parses catches, captures Fish Again button, and tracks LEVEL UP', () => {
        const mgr = new FisherManager();
        createdManagers.push(mgr);
        const acc = 9102;
        const client = makeMockClient();

        mgr.saveConfig(acc, {
            guildId: '900000000000000002',
            channelId: '111111111111111111',
        });

        const catchMsg = {
            id: 'catch-msg-1',
            author: { id: VIRTUAL_FISHER_ID },
            channel: { id: '111111111111111111' },
            interaction: { user: { id: client.user.id } },
            content: '',
            embeds: [
                {
                    title: 'You caught:',
                    description: '🐟 **2 Cod**\n🐡 **1 Pufferfish**\n🎉 **LEVEL UP!** You are now level 12!',
                },
            ],
            components: [
                {
                    type: 1,
                    components: [
                        { type: 2, label: 'Fish Again', customId: 'fish_again_btn_42', disabled: false },
                    ],
                },
            ],
            async clickButton() {},
        };

        mgr.handleMessage(client, acc, catchMsg);

        const st = mgr.getStatus(acc, client);
        assert.equal(st.runtime.fishCount, 1);
        assert.equal(st.runtime.streak, 1);
        assert.equal(st.runtime.level, 12);
        assert.equal(st.runtime.recentCatches.length, 1);
        assert.ok(st.runtime.recentCatches[0].summary.includes('2 Cod'));

        const internal = mgr._getState(acc);
        assert.equal(internal.lastButtonCustomId, 'fish_again_btn_42');
        assert.equal(internal.lastMessageRef, catchMsg);
    });

    it('immediately pauses to CAPTCHA_PAUSED on CAPTCHA with NO auto-solving and blocks triggerAction', async () => {
        const mgr = new FisherManager();
        createdManagers.push(mgr);
        const acc = 9103;
        const client = makeMockClient();

        mgr.saveConfig(acc, {
            guildId: '900000000000000002',
            channelId: '111111111111111111',
            breakConfig: { enabled: false },
        });
        mgr.start(acc, client);

        const errorLogs = [];
        const origErr = console.error;
        console.error = (...args) => errorLogs.push(args.join(' '));
        try {
            mgr.handleMessage(client, acc, {
                id: 'captcha-msg-1',
                author: { id: VIRTUAL_FISHER_ID },
                channel: { id: '111111111111111111' },
                interaction: { user: { id: client.user.id } },
                content: '',
                embeds: [
                    {
                        title: 'Anti-bot Verification',
                        description: 'Please enter the captcha code using /verify to prove you are human.',
                        image: { url: 'https://cdn.example.com/captcha.png' },
                    },
                ],
                components: [],
            });
        } finally {
            console.error = origErr;
        }

        const st = mgr.getStatus(acc, client);
        assert.equal(st.runtime.status, 'CAPTCHA_PAUSED');
        assert.equal(st.runtime.captchaPaused, true);
        // Must NEVER attempt to solve/verify/click anything
        assert.equal(client._slashCalls.length, 0);
        assert.equal(client._sendCalls.length, 0);
        assert.ok(errorLogs.some((line) => line.includes('CAPTCHA detected')));

        // triggerAction must be blocked while CAPTCHA_PAUSED
        const blocked = await mgr.triggerAction(acc, client, 'sell');
        assert.equal(blocked.ok, false);
        assert.equal(client._slashCalls.length, 0);

        // Verification confirmed notice must NOT auto-resume
        mgr.handleMessage(client, acc, {
            id: 'captcha-done-1',
            author: { id: VIRTUAL_FISHER_ID },
            channel: { id: '111111111111111111' },
            content: 'You may now continue fishing!',
            embeds: [],
        });
        assert.equal(mgr.getStatus(acc, client).runtime.status, 'CAPTCHA_PAUSED');

        // Manual resume works, and then triggerAction works
        assert.equal(mgr.resume(acc, client).ok, true);
        assert.equal(mgr.getStatus(acc, client).runtime.status, 'RUNNING');

        const sellRes = await mgr.triggerAction(acc, client, 'sell');
        assert.equal(sellRes.ok, true);
        assert.equal(client._slashCalls.length, 1);
        assert.equal(client._slashCalls[0].cmd, 'sell');

        mgr.stop(acc);
    });

    it('auto-solves CAPTCHA with OCR (verify -> next candidate/regen -> resume)', async () => {
        const mgr = new FisherManager();
        createdManagers.push(mgr);
        const acc = 9111;
        const client = makeMockClient();

        mgr.saveConfig(acc, {
            guildId: '900000000000000002',
            channelId: '111111111111111111',
            captchaAutoSolve: true,
            ocrApiKey: 'test-ocr-key',
            breakConfig: { enabled: false },
        });
        const savedCfg = mgr.loadConfig(acc);
        assert.equal(savedCfg.captchaAutoSolve, true);
        assert.equal(savedCfg.ocrApiKey, 'test-ocr-key');

        mgr.start(acc, client);
        const state = mgr._getState(acc);
        mgr._clearTimers(state);

        const pngBytes = Buffer.from(
            'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
            'base64',
        );
        const fetchCalls = [];
        const origFetch = globalThis.fetch;
        const origErr = console.error;
        console.error = () => {};
        globalThis.fetch = async (url) => {
            const target = String(url);
            fetchCalls.push(target);
            if (target.includes('ocr.space')) {
                return new Response(
                    JSON.stringify({ OCRExitCode: 1, ParsedResults: [{ ParsedText: 'A7 K3' }] }),
                    { status: 200, headers: { 'content-type': 'application/json' } },
                );
            }
            return new Response(pngBytes, { status: 200, headers: { 'content-type': 'image/png' } });
        };

        try {
            mgr.handleMessage(client, acc, {
                id: 'cap-auto-1',
                author: { id: VIRTUAL_FISHER_ID },
                channel: { id: '111111111111111111' },
                interaction: { user: { id: client.user.id } },
                content: '',
                embeds: [
                    {
                        title: 'Anti-bot Verification',
                        description: 'Please enter the captcha code using /verify to prove you are human.',
                        image: { url: 'https://cdn.example.com/captcha-1.png' },
                    },
                ],
                components: [],
            });

            // Fishing is paused while the OCR runs, not silently running.
            assert.equal(mgr.getStatus(acc, client).runtime.status, 'CAPTCHA_PAUSED');

            await waitFor(
                () => client._slashCalls.some((call) => call.cmd === 'verify' && call.args[0] === 'A7K3'),
                6000,
                'first /verify submission',
            );
            assert.ok(fetchCalls.some((url) => url.includes('ocr.space')));

            // Wrong code -> no more candidates -> regen request
            mgr.handleMessage(client, acc, {
                id: 'cap-auto-wrong',
                author: { id: VIRTUAL_FISHER_ID },
                channel: { id: '111111111111111111' },
                content: 'Incorrect code.',
                embeds: [],
                components: [],
            });

            await waitFor(
                () => client._slashCalls.some((call) => call.cmd === 'verify' && call.args[0] === 'regen'),
                6000,
                '/verify regen request',
            );
            assert.equal(state.captcha.regens, 1);

            // Virtual Fisher answers with a fresh captcha image -> solved again
            mgr.handleMessage(client, acc, {
                id: 'cap-auto-2',
                author: { id: VIRTUAL_FISHER_ID },
                channel: { id: '111111111111111111' },
                content: '',
                embeds: [
                    {
                        title: 'Anti-bot Verification',
                        description: 'Please enter the captcha code using /verify to prove you are human.',
                        image: { url: 'https://cdn.example.com/captcha-2.png' },
                    },
                ],
                components: [],
            });

            await waitFor(
                () =>
                    client._slashCalls.filter((call) => call.cmd === 'verify' && call.args[0] === 'A7K3').length >= 2,
                6000,
                'second /verify submission',
            );

            // Correct answer -> verification notice -> auto resume
            mgr.handleMessage(client, acc, {
                id: 'cap-auto-done',
                author: { id: VIRTUAL_FISHER_ID },
                channel: { id: '111111111111111111' },
                content: 'You may now continue fishing!',
                embeds: [],
                components: [],
            });

            const st = mgr.getStatus(acc, client);
            assert.equal(st.runtime.status, 'RUNNING');
            assert.equal(st.runtime.captchaSolving, false);
            assert.equal(state.captcha.phase, 'idle');
        } finally {
            globalThis.fetch = origFetch;
            console.error = origErr;
            mgr.stop(acc);
        }
    });

    it('auto-solves text-only CAPTCHA (Components V2) without OCR by submitting the embedded code', async () => {
        const mgr = new FisherManager();
        createdManagers.push(mgr);
        const acc = 9113;
        const client = makeMockClient();

        // Tanpa OCR key: captcha versi teks tetap bisa dijawab langsung.
        mgr.saveConfig(acc, {
            guildId: '900000000000000002',
            channelId: '111111111111111111',
            captchaAutoSolve: true,
            ocrApiKey: '',
            breakConfig: { enabled: false },
        });
        mgr.start(acc, client);
        const state = mgr._getState(acc);
        mgr._clearTimers(state);

        const origErr = console.error;
        console.error = () => {};
        try {
            mgr.handleMessage(client, acc, {
                id: 'text-cap-1',
                author: { id: VIRTUAL_FISHER_ID },
                channel: { id: '111111111111111111' },
                interaction: { user: { id: client.user.id } },
                content: '',
                embeds: [],
                components: [
                    {
                        type: 17,
                        components: [
                            { type: 10, content: '### Anti-bot\n/verify <result>' },
                            {
                                type: 10,
                                content: 'Code: **sQ6L**\nPlease use **/verify ``sQ6L``** to continue playing.',
                            },
                            { type: 10, content: '-# All captchas are case sensitive.' },
                        ],
                    },
                ],
            });

            assert.equal(mgr.getStatus(acc, client).runtime.status, 'CAPTCHA_PAUSED');
            await waitFor(
                () => client._slashCalls.some((call) => call.cmd === 'verify' && call.args[0] === 'sQ6L'),
                4000,
                'text captcha /verify submission',
            );

            // Captcha benar -> notifikasi verifikasi -> auto resume
            mgr.handleMessage(client, acc, {
                id: 'text-cap-done',
                author: { id: VIRTUAL_FISHER_ID },
                channel: { id: '111111111111111111' },
                content: 'You may now continue fishing!',
                embeds: [],
                components: [],
            });

            const st = mgr.getStatus(acc, client);
            assert.equal(st.runtime.status, 'RUNNING');
            assert.equal(st.runtime.captchaSolving, false);
            assert.equal(state.captcha.phase, 'idle');
        } finally {
            console.error = origErr;
            mgr.stop(acc);
        }
    });

    it('recovers the code from channel history when Virtual Fisher only sends a reminder message', async () => {
        const mgr = new FisherManager();
        createdManagers.push(mgr);
        const acc = 9114;
        const client = makeMockClient();

        // Simulasi LOW_MEMORY_MODE: tanpa channel.messages, pakai REST client.api.
        client.api = {
            channels: {
                '111111111111111111': {
                    messages: {
                        async get() {
                            return [
                                {
                                    id: '1577326237259399168',
                                    author: { id: VIRTUAL_FISHER_ID },
                                    content: '',
                                    embeds: [],
                                    components: [
                                        {
                                            type: 17,
                                            components: [{ type: 10, content: '### You caught:\n3 Fish' }],
                                        },
                                    ],
                                },
                                {
                                    id: '1577326261519253635',
                                    author: { id: VIRTUAL_FISHER_ID },
                                    content: '',
                                    embeds: [],
                                    components: [
                                        {
                                            type: 17,
                                            components: [
                                                { type: 10, content: '### Anti-bot\n/verify <result>' },
                                                { type: 10, content: 'Code: **Tq7W**' },
                                            ],
                                        },
                                    ],
                                },
                            ];
                        },
                    },
                },
            },
        };

        mgr.saveConfig(acc, {
            guildId: '900000000000000002',
            channelId: '111111111111111111',
            captchaAutoSolve: true,
            ocrApiKey: '',
            breakConfig: { enabled: false },
        });
        mgr.start(acc, client);
        const state = mgr._getState(acc);
        mgr._clearTimers(state);

        const origErr = console.error;
        console.error = () => {};
        try {
            mgr.handleMessage(client, acc, {
                id: 'reminder-1',
                author: { id: VIRTUAL_FISHER_ID },
                channel: { id: '111111111111111111' },
                content: 'ℹ️ To continue, solve the captcha posted above with the **/verify** command.',
                embeds: [],
                components: [],
            });

            // Pause terjadi langsung, walau pencarian kode masih async.
            assert.equal(mgr.getStatus(acc, client).runtime.status, 'CAPTCHA_PAUSED');
            await waitFor(
                () => client._slashCalls.some((call) => call.cmd === 'verify' && call.args[0] === 'Tq7W'),
                4000,
                'history code /verify submission',
            );
        } finally {
            console.error = origErr;
            mgr.stop(acc);
        }
    });

    it('requests /verify regen when the text CAPTCHA code is rejected, then solves the new one', async () => {
        const mgr = new FisherManager();
        createdManagers.push(mgr);
        const acc = 9115;
        const client = makeMockClient();

        mgr.saveConfig(acc, {
            guildId: '900000000000000002',
            channelId: '111111111111111111',
            captchaAutoSolve: true,
            ocrApiKey: '',
            breakConfig: { enabled: false },
        });
        mgr.start(acc, client);
        const state = mgr._getState(acc);
        mgr._clearTimers(state);

        const origErr = console.error;
        console.error = () => {};
        try {
            mgr.handleMessage(client, acc, {
                id: 'regen-cap-1',
                author: { id: VIRTUAL_FISHER_ID },
                channel: { id: '111111111111111111' },
                content: '',
                embeds: [],
                components: [
                    {
                        type: 17,
                        components: [
                            { type: 10, content: '### Anti-bot\n/verify <result>' },
                            { type: 10, content: 'Code: **Ab12**' },
                        ],
                    },
                ],
            });
            await waitFor(
                () => client._slashCalls.some((call) => call.cmd === 'verify' && call.args[0] === 'Ab12'),
                4000,
                'first text code submission',
            );

            // Kode ditolak -> tidak ada kandidat lain -> minta captcha baru.
            mgr.handleMessage(client, acc, {
                id: 'regen-cap-bad',
                author: { id: VIRTUAL_FISHER_ID },
                channel: { id: '111111111111111111' },
                content: 'Incorrect code.',
                embeds: [],
                components: [],
            });
            await waitFor(
                () => client._slashCalls.some((call) => call.cmd === 'verify' && call.args[0] === 'regen'),
                4000,
                'regen request',
            );
            assert.equal(state.captcha.phase, 'awaiting-image');
            assert.equal(state.captcha.regens, 1);
            assert.equal(mgr.getStatus(acc, client).runtime.captchaSolving, true);

            // Captcha baru dari regen (masih versi teks) -> langsung dijawab.
            mgr.handleMessage(client, acc, {
                id: 'regen-cap-2',
                author: { id: VIRTUAL_FISHER_ID },
                channel: { id: '111111111111111111' },
                content: '',
                embeds: [],
                components: [
                    {
                        type: 17,
                        components: [
                            { type: 10, content: '### Anti-bot\n/verify <result>' },
                            { type: 10, content: 'Code: **Zx34**' },
                        ],
                    },
                ],
            });
            await waitFor(
                () => client._slashCalls.some((call) => call.cmd === 'verify' && call.args[0] === 'Zx34'),
                4000,
                'regenerated code submission',
            );

            mgr.handleMessage(client, acc, {
                id: 'regen-cap-done',
                author: { id: VIRTUAL_FISHER_ID },
                channel: { id: '111111111111111111' },
                content: 'You may now continue fishing!',
                embeds: [],
                components: [],
            });

            const st = mgr.getStatus(acc, client);
            assert.equal(st.runtime.status, 'RUNNING');
            assert.equal(st.runtime.captchaRegens, 0);
        } finally {
            console.error = origErr;
            mgr.stop(acc);
        }
    });

    it('stops after MAX_CAPTCHA_REGENS and pauses for manual verification', async () => {
        const mgr = new FisherManager();
        createdManagers.push(mgr);
        const acc = 9116;
        const client = makeMockClient();

        mgr.saveConfig(acc, {
            guildId: '900000000000000002',
            channelId: '111111111111111111',
            captchaAutoSolve: true,
            ocrApiKey: '',
            breakConfig: { enabled: false },
        });
        mgr.start(acc, client);
        const state = mgr._getState(acc);
        mgr._clearTimers(state);

        const origErr = console.error;
        console.error = () => {};
        try {
            mgr.handleMessage(client, acc, {
                id: 'maxregen-cap-1',
                author: { id: VIRTUAL_FISHER_ID },
                channel: { id: '111111111111111111' },
                content: '',
                embeds: [],
                components: [
                    {
                        type: 17,
                        components: [
                            { type: 10, content: '### Anti-bot\n/verify <result>' },
                            { type: 10, content: 'Code: **Qw98**' },
                        ],
                    },
                ],
            });
            await waitFor(
                () => client._slashCalls.some((call) => call.cmd === 'verify' && call.args[0] === 'Qw98'),
                4000,
                'code submission before regen cap',
            );

            // Regens sudah mentok -> kode ditolak tidak boleh memicu regen lagi.
            state.captcha.regens = 5;
            mgr.handleMessage(client, acc, {
                id: 'maxregen-cap-bad',
                author: { id: VIRTUAL_FISHER_ID },
                channel: { id: '111111111111111111' },
                content: 'Incorrect code.',
                embeds: [],
                components: [],
            });

            await waitFor(() => state.captcha.autoSolve === false, 4000, 'manual fallback');
            assert.equal(state.captcha.phase, 'failed');
            assert.equal(state.captcha.regens, 5);
            assert.equal(
                client._slashCalls.some((call) => call.cmd === 'verify' && call.args[0] === 'regen'),
                false,
            );
        } finally {
            console.error = origErr;
            mgr.stop(acc);
        }
    });

    it('falls back to CAPTCHA_PAUSED when auto-solve runs out of regens or has no API key', async () => {
        const mgr = new FisherManager();
        createdManagers.push(mgr);
        const acc = 9112;
        const client = makeMockClient();

        // enabled but no key -> manual pause, no OCR/network call
        mgr.saveConfig(acc, {
            guildId: '900000000000000002',
            channelId: '111111111111111111',
            captchaAutoSolve: true,
            ocrApiKey: '',
            breakConfig: { enabled: false },
        });
        mgr.start(acc, client);
        const state = mgr._getState(acc);
        mgr._clearTimers(state);

        const origErr = console.error;
        console.error = () => {};
        try {
            mgr.handleMessage(client, acc, {
                id: 'cap-nokey-1',
                author: { id: VIRTUAL_FISHER_ID },
                channel: { id: '111111111111111111' },
                content: 'Please verify that you are human using /verify.',
                embeds: [{ title: 'Anti-bot', image: { url: 'https://cdn.example.com/nokey.png' } }],
                components: [],
            });
            assert.equal(mgr.getStatus(acc, client).runtime.status, 'CAPTCHA_PAUSED');
            assert.equal(client._slashCalls.length, 0);
            assert.equal(state.captcha.autoSolve, false);
        } finally {
            console.error = origErr;
            mgr.stop(acc);
        }
    });

    it('detects Components V2 (TEXT_DISPLAY + MEDIA_GALLERY) catches and CAPTCHAs', () => {
        const mgr = new FisherManager();
        createdManagers.push(mgr);
        const acc = 9109;
        const client = makeMockClient();

        mgr.saveConfig(acc, {
            guildId: '900000000000000002',
            channelId: '111111111111111111',
            breakConfig: { enabled: false },
        });
        mgr.start(acc, client);

        // 1. Components V2 catch using discord.js-selfbot-v13 string component types
        mgr.handleMessage(client, acc, {
            id: 'v2-catch-1',
            author: { id: VIRTUAL_FISHER_ID },
            channel: { id: '111111111111111111' },
            content: '',
            embeds: [],
            components: [
                {
                    type: 'CONTAINER',
                    components: [
                        { type: 'TEXT_DISPLAY', content: '### You caught:\n🐟 **3 Salmon**' },
                        {
                            type: 'ACTION_ROW',
                            components: [
                                { type: 'BUTTON', label: 'Fish Again', customId: 'v2_fish_btn', disabled: false },
                            ],
                        },
                    ],
                },
            ],
            async clickButton() {},
        });
        assert.equal(mgr.getStatus(acc, client).runtime.fishCount, 1);
        assert.equal(mgr._getState(acc).lastButtonCustomId, 'v2_fish_btn');

        // 2. Components V2 CAPTCHA with TEXT_DISPLAY + MEDIA_GALLERY (discord.js-selfbot-v13 string types)
        const origErr = console.error;
        console.error = () => {};
        try {
            mgr.handleMessage(client, acc, {
                id: 'v2-captcha-1',
                author: { id: VIRTUAL_FISHER_ID },
                channel: { id: '111111111111111111' },
                content: '',
                embeds: [],
                components: [
                    {
                        type: 'CONTAINER',
                        components: [
                            { type: 'TEXT_DISPLAY', content: '**Anti-bot**\nTo continue, use `/verify <code>`.' },
                            {
                                type: 'MEDIA_GALLERY',
                                items: [{ media: { url: 'https://cdn.example.com/v2-captcha.png' }, description: null }],
                            },
                            {
                                type: 'ACTION_ROW',
                                components: [
                                    { type: 'BUTTON', label: 'Regenerate', customId: 'captcha_regen', disabled: false },
                                ],
                            },
                        ],
                    },
                ],
            });
        } finally {
            console.error = origErr;
        }

        assert.equal(mgr.getStatus(acc, client).runtime.status, 'CAPTCHA_PAUSED');
        assert.equal(mgr._getState(acc).lastMessageRef, null);
        mgr.stop(acc);
    });

    it('handles raw gateway MESSAGE_UPDATE (MessageManager:0 bypass) for catches, dedup, and CAPTCHA edits', () => {
        const mgr = new FisherManager();
        createdManagers.push(mgr);
        const acc = 9110;
        const client = makeMockClient();

        mgr.saveConfig(acc, {
            guildId: '900000000000000002',
            channelId: '111111111111111111',
            breakConfig: { enabled: false },
        });
        mgr.start(acc, client);

        // Raw gateway MESSAGE_UPDATE catch (snake_case fields, numeric component types)
        const rawCatch = normalizeRawGatewayMessage(client, {
            id: 'raw-msg-1',
            channel_id: '111111111111111111',
            guild_id: '900000000000000002',
            author: { id: VIRTUAL_FISHER_ID },
            edited_timestamp: '2026-11-30T09:00:00.000Z',
            content: '',
            embeds: [{ title: 'You caught:', description: '🐟 **1 Tuna**' }],
            components: [{ type: 1, components: [{ type: 2, label: 'Fish Again', custom_id: 'btn_raw_1' }] }],
        });
        mgr.handleMessage(client, acc, rawCatch);
        // Duplicate delivery of exact same edit should NOT double-count
        mgr.handleMessage(client, acc, rawCatch);
        assert.equal(mgr.getStatus(acc, client).runtime.fishCount, 1);
        assert.equal(mgr.getLastMessageId(acc), 'raw-msg-1');

        // Raw gateway MESSAGE_UPDATE editing the SAME tracked message into a CAPTCHA (even without author)
        const origErr = console.error;
        console.error = () => {};
        try {
            const rawCaptchaEdit = normalizeRawGatewayMessage(client, {
                id: 'raw-msg-1',
                channel_id: '111111111111111111',
                guild_id: '900000000000000002',
                edited_timestamp: '2026-11-30T09:00:04.000Z',
                content: '',
                embeds: [{ title: '**You must verify first!**', description: 'Please verify before continuing.' }],
                components: [],
            });
            mgr.handleMessage(client, acc, rawCaptchaEdit);
        } finally {
            console.error = origErr;
        }

        assert.equal(mgr.getStatus(acc, client).runtime.status, 'CAPTCHA_PAUSED');
        mgr.stop(acc);
    });

    it('inspects sendSlash/clickButton return values (ephemeral CAPTCHA & Modal) and pauses DM CAPTCHA', async () => {
        const mgr = new FisherManager();
        createdManagers.push(mgr);
        const acc = 9117;
        const client = makeMockClient();

        // Make sendSlash return an ephemeral CAPTCHA message directly
        client._textChannel.sendSlash = async (botId, cmd, ...args) => {
            client._slashCalls.push({ botId, cmd, args });
            return {
                id: 'ephemeral-cap-1',
                author: { id: VIRTUAL_FISHER_ID },
                channel: { id: '111111111111111111' },
                content: '⚠️ You must verify before you can fish again!',
                embeds: [],
                components: [],
            };
        };

        mgr.saveConfig(acc, {
            guildId: '900000000000000002',
            channelId: '111111111111111111',
            breakConfig: { enabled: false },
        });
        mgr.start(acc, client);
        const state = mgr._getState(acc);
        mgr._clearTimers(state);

        const origErr = console.error;
        console.error = () => {};
        try {
            await mgr._tick(acc);
            assert.equal(mgr.getStatus(acc, client).runtime.status, 'CAPTCHA_PAUSED');
            assert.equal(state.timers.loop, null);

            // Resume and verify DM CAPTCHA also pauses immediately
            mgr.resume(acc, client);
            mgr._clearTimers(state);
            mgr.handleMessage(client, acc, {
                id: 'dm-cap-1',
                author: { id: VIRTUAL_FISHER_ID },
                channel: { id: 'dm-chan-99', type: 'DM' },
                content: 'Anti-bot check: Please complete verification to continue.',
                embeds: [],
                components: [],
            });
            assert.equal(mgr.getStatus(acc, client).runtime.status, 'CAPTCHA_PAUSED');

            // Resume and verify Modal popup also pauses immediately
            mgr.resume(acc, client);
            mgr._clearTimers(state);
            mgr.handleModal(client, acc, {
                id: 'modal-cap-1',
                applicationId: VIRTUAL_FISHER_ID,
                title: 'Human Verification',
                customId: 'vf_verify_modal',
            });
            assert.equal(mgr.getStatus(acc, client).runtime.status, 'CAPTCHA_PAUSED');
        } finally {
            console.error = origErr;
        }

        mgr.stop(acc);
    });

    it('triggers safety pause on repeated unrecognized image/blocking responses from Virtual Fisher', () => {
        const mgr = new FisherManager();
        createdManagers.push(mgr);
        const acc = 9120;
        const client = makeMockClient();

        mgr.saveConfig(acc, {
            guildId: '900000000000000002',
            channelId: '111111111111111111',
            breakConfig: { enabled: false },
        });
        mgr.start(acc, client);

        const origErr = console.error;
        console.error = () => {};
        try {
            // Two consecutive unrecognized image-bearing replies without Fish Again
            for (let i = 1; i <= 2; i++) {
                mgr.handleMessage(client, acc, {
                    id: `unknown-img-${i}`,
                    author: { id: VIRTUAL_FISHER_ID },
                    channel: { id: '111111111111111111' },
                    content: '',
                    embeds: [
                        {
                            title: 'Mystery Check',
                            description: 'Select the odd symbol out.',
                            image: { url: 'https://cdn.example.com/mystery.png' },
                        },
                    ],
                    components: [],
                });
            }
        } finally {
            console.error = origErr;
        }

        assert.equal(mgr.getStatus(acc, client).runtime.status, 'CAPTCHA_PAUSED');
        mgr.stop(acc);
    });

    it('does not falsely trigger CAPTCHA_PAUSED on manual user interactions (/shop, bait shop edits, non-captcha modals, duplicate deliveries)', () => {
        const mgr = new FisherManager();
        createdManagers.push(mgr);
        const acc = 9118;
        const client = makeMockClient();

        mgr.saveConfig(acc, {
            guildId: '900000000000000002',
            channelId: '111111111111111111',
            breakConfig: { enabled: false },
        });
        mgr.start(acc, client);
        const state = mgr._getState(acc);
        mgr._clearTimers(state);

        // 1. User manually runs /shop (with Discord.js interaction.commandName)
        mgr.handleMessage(client, acc, {
            id: 'shop-msg-1',
            author: { id: VIRTUAL_FISHER_ID },
            channel: { id: '111111111111111111' },
            interaction: { commandName: 'shop', type: 'APPLICATION_COMMAND', user: { id: client.user.id } },
            content: '',
            embeds: [
                {
                    title: 'Shop Categories',
                    description: '/shop rods - Shop for different rods.\n/shop bait - Purchase bait for various buffs.',
                },
            ],
            components: [],
        });

        // 2. User runs /shop bait and interacts with it multiple times (including raw MESSAGE_UPDATE edits without interaction metadata)
        const baitShopMsg = {
            id: 'shop-bait-1',
            author: { id: VIRTUAL_FISHER_ID },
            channel: { id: '111111111111111111' },
            interaction: { commandName: 'shop bait', type: 'APPLICATION_COMMAND', user: { id: client.user.id } },
            content: '',
            embeds: [
                {
                    title: 'Bait Shop',
                    description: 'Bait is consumed per cast so make sure to stock up.\nYour balance: $2,797\nNo bait selected',
                },
            ],
            components: [
                {
                    type: 1,
                    components: [
                        { type: 3, custom_id: 'bait_select', placeholder: 'Select a bait', options: [{ label: 'Worms' }] },
                    ],
                },
            ],
        };
        mgr.handleMessage(client, acc, baitShopMsg);
        // Simulate repeated component edits on that same shop message without interaction field
        for (let i = 1; i <= 5; i++) {
            mgr.handleMessage(client, acc, {
                id: 'shop-bait-1',
                author: { id: VIRTUAL_FISHER_ID },
                channel: { id: '111111111111111111' },
                editedTimestamp: 1700000000000 + i * 1000,
                content: '',
                embeds: [
                    {
                        title: 'Custom Menu Page ' + i,
                        description: 'Some dynamic shop item view.',
                        image: { url: `https://cdn.example.com/item-${i}.png` },
                    },
                ],
                components: [],
            });
        }

        // 3. Non-CAPTCHA modal from manual interaction (e.g. Buy Custom Amount)
        mgr.handleModal(client, acc, {
            id: 'modal-shop-1',
            applicationId: VIRTUAL_FISHER_ID,
            title: 'Buy Custom Amount',
            customId: 'shop_buy_qty',
        });

        assert.equal(mgr.getStatus(acc, client).runtime.status, 'RUNNING');
        assert.equal(state.nonCatchRepliesInRow, 0);

        // 4. Duplicate delivery of the exact same unrecognized message must only count once
        const dupUnknown = {
            id: 'unknown-dup-1',
            author: { id: VIRTUAL_FISHER_ID },
            channel: { id: '111111111111111111' },
            editedTimestamp: 1700000010000,
            content: 'Unexpected notice from bot',
            embeds: [],
            components: [],
        };
        mgr.handleMessage(client, acc, dupUnknown);
        mgr.handleMessage(client, acc, dupUnknown);
        assert.equal(state.nonCatchRepliesInRow, 1);
        assert.equal(mgr.getStatus(acc, client).runtime.status, 'RUNNING');

        mgr.stop(acc);
    });

    it('handles Component validation failed on Fish Again click without unhandled rejection and falls back to /fish', async () => {
        const mgr = new FisherManager();
        createdManagers.push(mgr);
        const acc = 9119;
        const client = makeMockClient();

        mgr.saveConfig(acc, {
            guildId: '900000000000000002',
            channelId: '111111111111111111',
            breakConfig: { enabled: false },
        });
        mgr.start(acc, client);
        const state = mgr._getState(acc);
        mgr._clearTimers(state);

        let postCalls = 0;
        const fakeMessage = {
            id: 'stale-fish-msg-1',
            guildId: '900000000000000002',
            channelId: '111111111111111111',
            applicationId: VIRTUAL_FISHER_ID,
            flags: { bitfield: 32768 },
            client: {
                sessionId: 'sess-1',
                api: {
                    interactions: {
                        async post() {
                            postCalls += 1;
                            const err = new Error('Invalid Form Body\ndata: Component validation failed');
                            err.code = 50035;
                            err.httpStatus = 400;
                            throw err;
                        },
                    },
                },
                on() {},
                removeListener() {},
                incrementMaxListeners() {},
                decrementMaxListeners() {},
            },
            resolveComponent(cid) {
                return { type: 'BUTTON', customId: cid, disabled: false };
            },
            clickButton() {
                throw new Error('should not call unsafe clickButton when api.interactions.post exists');
            },
        };

        state.lastMessageRef = fakeMessage;
        state.lastButtonCustomId = 'fish_again_stale';

        await mgr._sendFishAction(acc, state, client._textChannel);

        assert.equal(postCalls, 1);
        assert.equal(state.lastMessageRef, null);
        assert.equal(state.lastButtonCustomId, null);
        assert.equal(client._slashCalls.length, 1);
        assert.equal(client._slashCalls[0].cmd, 'fish');

        mgr.stop(acc);
    });
});

// ── OwoManager ───────────────────────────────────────────────────────────────

describe('OwoManager', () => {
    it('saves/loads nested config and runs start -> pause -> resume -> stop lifecycle', () => {
        const mgr = new OwoManager();
        createdManagers.push(mgr);
        const acc = 9104;
        const client = makeMockClient();

        assert.equal(mgr.start(acc, client).ok, false);

        const saved = mgr.saveConfig(acc, {
            guildId: '900000000000000002',
            channelId: '111111111111111111',
            prefix: 'w',
            commands: {
                coinflip: { enabled: true, bet: 250, side: 'tails', maxLoss: 500 },
            },
            breakConfig: { enabled: false },
        });
        assert.equal(saved.channelId, '111111111111111111');
        assert.equal(saved.prefix, 'w');
        assert.equal(saved.commands.coinflip.enabled, true);
        assert.equal(saved.commands.coinflip.bet, 250);
        assert.equal(saved.commands.coinflip.side, 'tails');
        assert.equal(saved.commands.coinflip.maxLoss, 500);
        // Existing default commands preserved
        assert.equal(saved.commands.hunt.enabled, true);

        assert.equal(mgr.start(acc, client).ok, true);
        assert.equal(mgr.getStatus(acc, client).runtime.status, 'RUNNING');

        assert.equal(mgr.pause(acc).ok, true);
        assert.equal(mgr.getStatus(acc, client).runtime.status, 'PAUSED');

        assert.equal(mgr.resume(acc, client).ok, true);
        assert.equal(mgr.getStatus(acc, client).runtime.status, 'RUNNING');

        assert.equal(mgr.stop(acc).ok, true);
        assert.equal(mgr.getStatus(acc, client).runtime.status, 'STOPPED');
    });

    it('parses cowoncy balance, coinflip/slots outcomes (with dedup), and enforces maxLoss guard', () => {
        const mgr = new OwoManager();
        createdManagers.push(mgr);
        const acc = 9105;
        const client = makeMockClient({ username: 'myplayer' });

        mgr.saveConfig(acc, {
            guildId: '900000000000000002',
            channelId: '111111111111111111',
            commands: {
                hunt: { enabled: false },
                battle: { enabled: false },
                owoText: { enabled: false },
                daily: { enabled: false },
                coinflip: { enabled: true, bet: 300, side: 'heads', maxLoss: 500 },
                slots: { enabled: true, bet: 200, maxLoss: 500 },
            },
            breakConfig: { enabled: false },
        });

        // Balance message
        mgr.handleMessage(client, acc, {
            id: 'cash-1',
            author: { id: OWO_BOT_ID },
            channel: { id: '111111111111111111', type: 'GUILD_TEXT' },
            content: '💳 | **myplayer**, you currently have **__12,345__ cowoncy**!',
        });
        assert.equal(mgr.getStatus(acc, client).runtime.cowoncy, 12345);

        // Coinflip win (+300 net)
        mgr.handleMessage(client, acc, {
            id: 'cf-win-1',
            author: { id: OWO_BOT_ID },
            channel: { id: '111111111111111111', type: 'GUILD_TEXT' },
            content: '**myplayer** spent 300 and chose heads\nThe coin spins... and you won 600!!',
        });
        // Duplicate message ID should be ignored
        mgr.handleMessage(client, acc, {
            id: 'cf-win-1',
            author: { id: OWO_BOT_ID },
            channel: { id: '111111111111111111', type: 'GUILD_TEXT' },
            content: '**myplayer** spent 300 and chose heads\nThe coin spins... and you won 600!!',
        });
        assert.equal(mgr.getStatus(acc, client).runtime.netGamble, 300);
        assert.equal(mgr.getStatus(acc, client).runtime.cowoncy, 12645);

        // Slots loss (-800 net -> total netGamble = -500, hits maxLoss 500)
        mgr.handleMessage(client, acc, {
            id: 'slots-loss-1',
            author: { id: OWO_BOT_ID },
            channel: { id: '111111111111111111', type: 'GUILD_TEXT' },
            content: '`___SLOTS___`\n**myplayer** bet 800 and won nothing... :c',
        });
        assert.equal(mgr.getStatus(acc, client).runtime.netGamble, -500);
        assert.equal(mgr.getStatus(acc, client).runtime.cowoncy, 11845);

        // maxLoss guard must block picking coinflip and slots
        const cfg = mgr.loadConfig(acc);
        const state = mgr._ensureState(acc, client);
        const now = Date.now();
        state.nextDue.coinflip = now - 1000;
        state.nextDue.slots = now - 1000;
        const picked = mgr._pickNextCommand(cfg, state, now);
        assert.equal(picked.cmdKey, null);
    });

    it('detects CAPTCHA in both guild channel and DM, pauses immediately with NO auto-solving', async () => {
        const mgr = new OwoManager();
        createdManagers.push(mgr);
        const acc = 9106;
        const client = makeMockClient({ username: 'captchauser' });

        mgr.saveConfig(acc, {
            guildId: '900000000000000002',
            channelId: '111111111111111111',
            breakConfig: { enabled: false },
        });
        mgr.start(acc, client);

        const errorLogs = [];
        const origErr = console.error;
        console.error = (...args) => errorLogs.push(args.join(' '));
        try {
            // 1. Channel CAPTCHA
            mgr.handleMessage(client, acc, {
                id: 'owo-cap-chan',
                author: { id: OWO_BOT_ID },
                channel: { id: '111111111111111111', type: 'GUILD_TEXT' },
                content: '⚠️ | **captchauser**, please complete your captcha to verify that you are human! https://owobot.com/captcha',
            });
            assert.equal(mgr.getStatus(acc, client).runtime.status, 'CAPTCHA_PAUSED');
            assert.equal(client._sendCalls.length, 0);

            // triggerAction blocked during CAPTCHA_PAUSED
            const blocked = await mgr.triggerAction(acc, client, 'hunt');
            assert.equal(blocked.ok, false);
            assert.equal(client._sendCalls.length, 0);

            // Manual verification confirmed message must NOT auto-resume
            mgr.handleMessage(client, acc, {
                id: 'owo-verified-dm',
                author: { id: OWO_BOT_ID },
                channel: { id: 'dm-channel-1', type: 'DM' },
                content: 'Thank you! I have verified that you are human! :3',
            });
            assert.equal(mgr.getStatus(acc, client).runtime.status, 'CAPTCHA_PAUSED');

            // Resume manually, then verify DM CAPTCHA also pauses immediately
            assert.equal(mgr.resume(acc, client).ok, true);
            assert.equal(mgr.getStatus(acc, client).runtime.status, 'RUNNING');

            mgr.handleMessage(client, acc, {
                id: 'owo-cap-dm',
                author: { id: OWO_BOT_ID },
                channel: { id: 'dm-channel-1', type: 'DM' },
                content: 'Beep Boop. Are you a real human? Please reply with the letterword.',
                attachments: [{ url: 'https://cdn.example.com/owo-cap.png' }],
            });
            assert.equal(mgr.getStatus(acc, client).runtime.status, 'CAPTCHA_PAUSED');
            assert.equal(client._sendCalls.length, 0);
        } finally {
            console.error = origErr;
        }

        assert.ok(errorLogs.length >= 2);
        mgr.stop(acc);
    });
});

// ── dashboard/farming.routes.js ──────────────────────────────────────────────

describe('dashboard/farming.routes.js', () => {
    it('registers all expected routes and returns 503 when client is missing', async () => {
        const { gets, posts } = mountFarmingRoutes();

        const expectedGets = [
            '/api/farming/guilds',
            '/api/farming/channels/:guildId',
            '/api/farming/fisher/status',
            '/api/farming/owo/status',
        ];
        const expectedPosts = [
            '/api/farming/fisher/config',
            '/api/farming/fisher/start',
            '/api/farming/fisher/stop',
            '/api/farming/fisher/pause',
            '/api/farming/fisher/resume',
            '/api/farming/fisher/skip-break',
            '/api/farming/fisher/action',
            '/api/farming/owo/config',
            '/api/farming/owo/start',
            '/api/farming/owo/stop',
            '/api/farming/owo/pause',
            '/api/farming/owo/resume',
            '/api/farming/owo/skip-break',
            '/api/farming/owo/action',
        ];

        for (const route of expectedGets) {
            assert.ok(gets.has(route), `missing GET ${route}`);
            const res = mockRes();
            await gets.get(route)({ client: null, accountIndex: 9106, params: { guildId: '1' } }, res);
            assert.equal(res.statusCode, 503, `GET ${route} should return 503 without client`);
            assert.equal(res.body.success, false);
        }

        for (const route of expectedPosts) {
            assert.ok(posts.has(route), `missing POST ${route}`);
            const res = mockRes();
            await posts.get(route)({ client: {}, accountIndex: 9106, body: {} }, res);
            assert.equal(res.statusCode, 503, `POST ${route} should return 503 without client.user`);
            assert.equal(res.body.success, false);
        }
    });

    it('serves sorted guilds and filtered text/announcement channels with parentName', () => {
        const { gets } = mountFarmingRoutes();
        const client = makeMockClient();

        // Guilds sorted alphabetically
        const gRes = mockRes();
        gets.get('/api/farming/guilds')({ client, accountIndex: 9106 }, gRes);
        assert.equal(gRes.statusCode, 200);
        assert.equal(gRes.body.success, true);
        assert.deepEqual(
            gRes.body.guilds.map((g) => g.name),
            ['Alpha Server', 'Zeta Server'],
        );
        assert.equal(gRes.body.guilds[1].iconUrl, 'https://cdn.discordapp.com/icons/zeta.png');

        // Channels filtered to GUILD_TEXT / GUILD_NEWS / 0 / 5, sorted by position
        const cRes = mockRes();
        gets.get('/api/farming/channels/:guildId')(
            { client, accountIndex: 9106, params: { guildId: '900000000000000002' } },
            cRes,
        );
        assert.equal(cRes.statusCode, 200);
        assert.equal(cRes.body.success, true);
        assert.deepEqual(
            cRes.body.channels.map((c) => ({ id: c.id, name: c.name, parentName: c.parentName })),
            [
                { id: '333333333333333333', name: 'bot-spam', parentName: 'Games' },
                { id: '222222222222222222', name: 'announcements', parentName: null },
                { id: '111111111111111111', name: 'farming-room', parentName: 'Games' },
                { id: '444444444444444444', name: 'updates', parentName: null },
            ],
        );

        // Unknown guild -> 404
        const missingRes = mockRes();
        gets.get('/api/farming/channels/:guildId')(
            { client, accountIndex: 9106, params: { guildId: '000000000000000000' } },
            missingRes,
        );
        assert.equal(missingRes.statusCode, 404);
    });

    it('handles full Virtual Fisher route lifecycle and action validation', async () => {
        const { gets, posts } = mountFarmingRoutes();
        const client = makeMockClient();
        // accountIndex 9106 -> accNum 9107
        const baseReq = { client, accountIndex: 9106 };

        // Status
        let res = mockRes();
        gets.get('/api/farming/fisher/status')(baseReq, res);
        assert.equal(res.statusCode, 200);
        assert.equal(res.body.success, true);
        assert.equal(res.body.runtime.status, 'STOPPED');

        // Start without channelId -> 400
        res = mockRes();
        posts.get('/api/farming/fisher/start')({ ...baseReq, body: {} }, res);
        assert.equal(res.statusCode, 400);
        assert.equal(res.body.success, false);

        // Config save
        res = mockRes();
        posts.get('/api/farming/fisher/config')(
            { ...baseReq, body: { cooldownSec: 5, breakConfig: { enabled: false } } },
            res,
        );
        assert.equal(res.statusCode, 200);
        assert.equal(res.body.config.cooldownSec, 5);

        // Start with inline guildId & channelId
        res = mockRes();
        posts.get('/api/farming/fisher/start')(
            { ...baseReq, body: { guildId: '900000000000000002', channelId: '111111111111111111' } },
            res,
        );
        assert.equal(res.statusCode, 200);
        assert.equal(res.body.success, true);
        assert.equal(res.body.runtime.status, 'RUNNING');
        assert.equal(res.body.config.channelId, '111111111111111111');

        // Pause -> Resume
        res = mockRes();
        posts.get('/api/farming/fisher/pause')(baseReq, res);
        assert.equal(res.statusCode, 200);
        assert.equal(res.body.runtime.status, 'PAUSED');

        res = mockRes();
        posts.get('/api/farming/fisher/resume')(baseReq, res);
        assert.equal(res.statusCode, 200);
        assert.equal(res.body.runtime.status, 'RUNNING');

        // Skip-break when not on break returns { success: true, skipped: false, ...status }
        res = mockRes();
        posts.get('/api/farming/fisher/skip-break')(baseReq, res);
        assert.equal(res.statusCode, 200);
        assert.equal(res.body.success, true);
        assert.equal(res.body.skipped, false);
        assert.ok(res.body.runtime);

        // Invalid action -> 400
        res = mockRes();
        await posts.get('/api/farming/fisher/action')({ ...baseReq, body: { action: 'hack' } }, res);
        assert.equal(res.statusCode, 400);

        // Valid action -> 200
        res = mockRes();
        await posts.get('/api/farming/fisher/action')({ ...baseReq, body: { action: 'daily' } }, res);
        assert.equal(res.statusCode, 200);
        assert.equal(res.body.success, true);
        assert.equal(res.body.action, 'daily');
        assert.equal(client._slashCalls.length, 1);

        // Stop
        res = mockRes();
        posts.get('/api/farming/fisher/stop')(baseReq, res);
        assert.equal(res.statusCode, 200);
        assert.equal(res.body.runtime.status, 'STOPPED');
    });

    it('handles full OwO Bot route lifecycle and action validation', async () => {
        const { gets, posts } = mountFarmingRoutes();
        const client = makeMockClient();
        // accountIndex 9107 -> accNum 9108
        const baseReq = { client, accountIndex: 9107 };

        // Status
        let res = mockRes();
        gets.get('/api/farming/owo/status')(baseReq, res);
        assert.equal(res.statusCode, 200);
        assert.equal(res.body.success, true);
        assert.equal(res.body.runtime.status, 'STOPPED');

        // Start without channelId -> 400
        res = mockRes();
        posts.get('/api/farming/owo/start')({ ...baseReq, body: {} }, res);
        assert.equal(res.statusCode, 400);
        assert.equal(res.body.success, false);

        // Config save
        res = mockRes();
        posts.get('/api/farming/owo/config')(
            { ...baseReq, body: { prefix: 'owo ', breakConfig: { enabled: false } } },
            res,
        );
        assert.equal(res.statusCode, 200);
        assert.equal(res.body.config.prefix, 'owo ');

        // Start with inline guildId & channelId
        res = mockRes();
        posts.get('/api/farming/owo/start')(
            { ...baseReq, body: { guildId: '900000000000000002', channelId: '111111111111111111' } },
            res,
        );
        assert.equal(res.statusCode, 200);
        assert.equal(res.body.success, true);
        assert.equal(res.body.runtime.status, 'RUNNING');

        // Pause -> Resume
        res = mockRes();
        posts.get('/api/farming/owo/pause')(baseReq, res);
        assert.equal(res.statusCode, 200);
        assert.equal(res.body.runtime.status, 'PAUSED');

        res = mockRes();
        posts.get('/api/farming/owo/resume')(baseReq, res);
        assert.equal(res.statusCode, 200);
        assert.equal(res.body.runtime.status, 'RUNNING');

        // Skip-break when not on break returns { success: true, skipped: false, ...status }
        res = mockRes();
        posts.get('/api/farming/owo/skip-break')(baseReq, res);
        assert.equal(res.statusCode, 200);
        assert.equal(res.body.success, true);
        assert.equal(res.body.skipped, false);
        assert.ok(res.body.runtime);

        // Invalid action -> 400
        res = mockRes();
        await posts.get('/api/farming/owo/action')({ ...baseReq, body: { action: 'invalid' } }, res);
        assert.equal(res.statusCode, 400);

        // Valid action -> 200
        res = mockRes();
        await posts.get('/api/farming/owo/action')({ ...baseReq, body: { action: 'cash' } }, res);
        assert.equal(res.statusCode, 200);
        assert.equal(res.body.success, true);
        assert.equal(res.body.action, 'cash');
        assert.deepEqual(client._sendCalls, ['owo cash']);

        // Stop
        res = mockRes();
        posts.get('/api/farming/owo/stop')(baseReq, res);
        assert.equal(res.statusCode, 200);
        assert.equal(res.body.runtime.status, 'STOPPED');
    });
});
