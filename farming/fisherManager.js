'use strict';

/**
 * fisherManager.js — Per-account Virtual Fisher automation manager using
 * Hymn+'s discord.js-selfbot-v13 clients.
 *
 * STRICT SAFETY POLICY:
 *   Never solves, OCRs, auto-verifies, or bypasses CAPTCHAs. When a CAPTCHA or
 *   anti-bot prompt is detected, automation immediately pauses into
 *   CAPTCHA_PAUSED and emits console.error so the user handles it manually.
 */

const path = require('path');
const { getStore } = require('../utils/jsonStore');
const {
    DEFAULT_BREAK_CONFIG,
    normalizeBreakConfig,
    formatDuration,
    BreakScheduler,
} = require('./breakScheduler');

const VIRTUAL_FISHER_ID = '574652751745777665';

const DATA_DIR = path.join(__dirname, '..', 'data');
const MAX_RECENT_CATCHES = 30;
const MAX_LOGS = 120;
const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_AUX_GAP_MS = 10_000;

const DEFAULT_FISHER_CONFIG = Object.freeze({
    guildId: '',
    channelId: '',
    cooldownSec: 3.8,
    autoStart: false,
    autoSell: false,
    autoDaily: false,
    moreFish: false,
    moreTreasures: false,
    boostsLength: 5,
    autoBuyBaits: false,
    bait: '',
    autoUpdateInventory: false,
    breakConfig: { ...DEFAULT_BREAK_CONFIG },
});

function cloneDefaultConfig() {
    return {
        ...DEFAULT_FISHER_CONFIG,
        breakConfig: { ...DEFAULT_BREAK_CONFIG },
    };
}

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

function randRange(min, max) {
    if (max <= min) return min;
    return min + Math.random() * (max - min);
}

/**
 * Box-Muller standard normal sample clamped to [-2, 2.5] to avoid extreme outliers.
 */
function sampleGaussian() {
    let u1 = 0;
    let u2 = 0;
    while (u1 <= 1e-7) u1 = Math.random();
    while (u2 <= 1e-7) u2 = Math.random();
    const z = Math.sqrt(-2.0 * Math.log(u1)) * Math.cos(2.0 * Math.PI * u2);
    return clamp(z, -1.5, 2.5);
}

function normalizeFisherConfig(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};

    const rawCd = Number(src.cooldownSec);
    const cooldownSec = Number.isFinite(rawCd)
        ? Math.round(clamp(rawCd, 2.2, 30) * 100) / 100
        : DEFAULT_FISHER_CONFIG.cooldownSec;

    return {
        guildId: typeof src.guildId === 'string' ? src.guildId.trim().slice(0, 32) : '',
        channelId: typeof src.channelId === 'string' ? src.channelId.trim().slice(0, 32) : '',
        cooldownSec,
        autoStart: Boolean(src.autoStart),
        autoSell: Boolean(src.autoSell),
        autoDaily: Boolean(src.autoDaily),
        moreFish: Boolean(src.moreFish),
        moreTreasures: Boolean(src.moreTreasures),
        boostsLength: Number(src.boostsLength) === 20 ? 20 : 5,
        autoBuyBaits: Boolean(src.autoBuyBaits),
        bait: typeof src.bait === 'string' ? src.bait.trim().slice(0, 64) : '',
        autoUpdateInventory: Boolean(src.autoUpdateInventory),
        breakConfig: normalizeBreakConfig(src.breakConfig),
    };
}

function formatTimeStamp(nowMs = Date.now()) {
    const d = new Date(nowMs);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    return `${hh}:${mm}:${ss}`;
}

function walkComponents(components, out = { buttons: [], texts: [] }) {
    if (!Array.isArray(components)) return out;
    for (const comp of components) {
        if (!comp || typeof comp !== 'object') continue;
        const type = comp.type;
        if (type === 2 || type === 'BUTTON') {
            out.buttons.push(comp);
        }
        if (type === 10 && typeof comp.content === 'string' && comp.content.trim()) {
            out.texts.push(comp.content);
        }
        if (Array.isArray(comp.components) && comp.components.length > 0) {
            walkComponents(comp.components, out);
        }
        if (comp.accessory && typeof comp.accessory === 'object') {
            const accType = comp.accessory.type;
            if (accType === 2 || accType === 'BUTTON') {
                out.buttons.push(comp.accessory);
            }
        }
    }
    return out;
}

function findFishAgainButtonId(components) {
    const { buttons } = walkComponents(components);
    for (const btn of buttons) {
        if (btn.disabled) continue;
        const label = String(btn.label || '').toLowerCase();
        const customId = btn.customId || btn.custom_id || '';
        if (customId && label.includes('fish again')) {
            return String(customId);
        }
    }
    return null;
}

function extractMessageInfo(message) {
    const content = typeof message.content === 'string' ? message.content : '';
    const embeds = Array.isArray(message.embeds) ? message.embeds : [];
    const { texts: compTexts } = walkComponents(message.components);

    let title = '';
    let description = '';
    const textParts = [];
    let hasImage = false;

    if (content) textParts.push(content);

    if (message.attachments) {
        const size = typeof message.attachments.size === 'number'
            ? message.attachments.size
            : (Array.isArray(message.attachments) ? message.attachments.length : 0);
        if (size > 0) hasImage = true;
    }

    for (const embed of embeds) {
        if (!embed || typeof embed !== 'object') continue;
        const eTitle = typeof embed.title === 'string' ? embed.title : '';
        const eDesc = typeof embed.description === 'string' ? embed.description : '';
        const eAuthor = embed.author && typeof embed.author.name === 'string' ? embed.author.name : '';
        const eFooter = embed.footer && typeof embed.footer.text === 'string' ? embed.footer.text : '';

        if (embed.image?.url || embed.thumbnail?.url) {
            // Note: thumbnails appear on normal embeds too; only treat full embed.image as captcha image signal
            if (embed.image?.url) hasImage = true;
        }

        if (eTitle) {
            textParts.push(eTitle);
            if (!title || eTitle.toLowerCase().includes('you caught')) {
                title = eTitle;
                description = eDesc;
            }
        }
        if (eDesc) {
            textParts.push(eDesc);
            if (!description) description = eDesc;
        }
        if (eAuthor) textParts.push(eAuthor);
        if (eFooter) textParts.push(eFooter);

        if (Array.isArray(embed.fields)) {
            for (const f of embed.fields) {
                if (!f) continue;
                if (f.name) textParts.push(String(f.name));
                if (f.value) textParts.push(String(f.value));
            }
        }
    }

    if (compTexts.length > 0) {
        const joinedComp = compTexts.join('\n');
        textParts.push(joinedComp);
        if (!title) {
            const idx = joinedComp.toLowerCase().indexOf('you caught');
            if (idx !== -1) {
                title = 'You caught:';
                description = joinedComp.slice(idx + 'you caught'.length).replace(/^[:\s\n]+/, '');
            }
        }
    }

    return {
        title,
        description,
        content,
        fullText: textParts.join('\n'),
        hasImage,
    };
}

function isCaptchaMessage(info) {
    const fullLower = info.fullText.toLowerCase();
    const titleLower = info.title.toLowerCase();

    // Never treat the post-verification confirmation as a new CAPTCHA prompt
    if (fullLower.includes('you may now continue')) {
        return false;
    }

    if (titleLower.includes('anti-bot') || fullLower.includes('anti-bot')) return true;
    if (fullLower.includes('captcha')) return true;
    if (fullLower.includes('/verify')) return true;

    if (
        fullLower.includes('are you a human') ||
        fullLower.includes('prove you are human') ||
        fullLower.includes('type the code') ||
        fullLower.includes('enter the code') ||
        fullLower.includes('verification code') ||
        fullLower.includes('bot verification')
    ) {
        return true;
    }

    if (
        fullLower.includes('verify') &&
        (
            fullLower.includes('human') ||
            fullLower.includes('code') ||
            fullLower.includes('bot') ||
            info.hasImage
        )
    ) {
        return true;
    }

    if (fullLower.includes('human') && (fullLower.includes('code') || info.hasImage)) {
        return true;
    }

    return false;
}

function parseCatchItems(description) {
    const items = [];
    let levelUp = null;
    const lines = String(description || '').split(/\r?\n/);

    for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;
        if (line.includes('#')) continue; // Global boost footer line

        if (line.includes('LEVEL UP!')) {
            const cleaned = line.replace(/<a?:[^:>]+:\d+>/g, '');
            const m = /(\d+)/.exec(cleaned);
            if (m) {
                const lvl = Number(m[1]);
                if (Number.isFinite(lvl) && lvl > 0) levelUp = lvl;
                items.push(`LEVEL UP -> ${lvl}`);
            } else {
                items.push('LEVEL UP!');
            }
            continue;
        }

        let clean = line
            .replace(/<a?:[^:>]+:\d+>/g, '')
            .replace(/:[a-zA-Z0-9_+-]+:\s*/g, '')
            .replace(/[*+`]/g, '')
            .replace(/\s{2,}/g, ' ')
            .trim();

        if (clean) items.push(clean);
    }

    const summary = items.slice(0, 3).join(', ') || 'Catch recorded';
    return { items, summary, levelUp };
}

function parseProfileStats(fullText) {
    const text = String(fullText || '');
    let balance = null;
    let level = null;

    const balMatch =
        /balance\s*[:-]?\s*\*{0,2}(\$[\d,]+(?:\.\d+)?|\d[\d,]*(?:\.\d+)?)/i.exec(text) ||
        /\*{0,2}(\$[\d,]+(?:\.\d+)?)\*{0,2}/.exec(text);
    if (balMatch && balMatch[1]) {
        balance = balMatch[1].startsWith('$') ? balMatch[1] : `$${balMatch[1]}`;
    }

    const lvlMatch =
        /(?:level|lvl\.?)\s*[:-]?\s*\*{0,2}(\d{1,6})\*{0,2}/i.exec(text);
    if (lvlMatch && lvlMatch[1]) {
        const parsedLvl = Number(lvlMatch[1]);
        if (Number.isFinite(parsedLvl) && parsedLvl > 0) {
            level = parsedLvl;
        }
    }

    return { balance, level };
}

function safeUnref(timer) {
    if (timer && typeof timer.unref === 'function') {
        timer.unref();
    }
    return timer;
}

class FisherManager {
    constructor() {
        this.stores = new Map();
        this.states = new Map();
    }

    _key(accNum) {
        return String(accNum);
    }

    _getStore(accNum) {
        const key = this._key(accNum);
        if (!this.stores.has(key)) {
            const filePath = path.join(DATA_DIR, `fisher_${key}.json`);
            const store = getStore(filePath, {
                defaultValue: cloneDefaultConfig,
                normalize: normalizeFisherConfig,
            });
            this.stores.set(key, store);
        }
        return this.stores.get(key);
    }

    _getState(accNum) {
        const key = this._key(accNum);
        if (!this.states.has(key)) {
            const cfg = this.loadConfig(accNum);
            const state = {
                accNum: key,
                status: 'STOPPED',
                client: null,
                startedAt: 0,
                lastCatchAt: 0,
                lastMessageId: null,
                lastButtonCustomId: null,
                lastMessageRef: null,
                fishCount: 0,
                streak: 0,
                balance: '',
                level: null,
                recentCatches: [],
                logs: [],
                inFlight: false,
                extraBackoffMs: 0,
                timers: {
                    loop: null,
                    breakPoll: null,
                    stagger: null,
                },
                taskTimestamps: {
                    nextSellAt: 0,
                    nextDailyAt: 0,
                    nextMoreFishAt: 0,
                    nextMoreTreasuresAt: 0,
                    nextBaitAt: 0,
                    nextProfileAt: 0,
                    lastAuxActionAt: 0,
                    baitIntervalSec: 20 * 60,
                },
                scheduler: null,
            };

            state.scheduler = new BreakScheduler(cfg.breakConfig, {
                onBreakStart: ({ reason, durationMs }) => {
                    this._log(state, `[*] ${reason}: istirahat selama ${formatDuration(durationMs)}.`);
                },
                onBreakEnd: ({ reason, interrupted }) => {
                    state.lastMessageRef = null;
                    state.lastButtonCustomId = null;
                    if (interrupted) {
                        this._log(state, `[*] ${reason || 'Istirahat'} dilewati, melanjutkan fishing.`);
                    } else {
                        this._log(state, `[*] ${reason || 'Istirahat'} selesai, melanjutkan fishing.`);
                    }
                },
            });

            this.states.set(key, state);
        }
        return this.states.get(key);
    }

    _log(state, message) {
        const line = `[${formatTimeStamp()}] ${message}`;
        state.logs.push(line);
        if (state.logs.length > MAX_LOGS) {
            state.logs.splice(0, state.logs.length - MAX_LOGS);
        }
    }

    _clearTimers(state, { keepStagger = false } = {}) {
        if (state.timers.loop) {
            clearTimeout(state.timers.loop);
            state.timers.loop = null;
        }
        if (state.timers.breakPoll) {
            clearTimeout(state.timers.breakPoll);
            state.timers.breakPoll = null;
        }
        if (!keepStagger && state.timers.stagger) {
            clearTimeout(state.timers.stagger);
            state.timers.stagger = null;
        }
    }

    _initTaskSchedules(state, cfg, nowMs = Date.now()) {
        const t = state.taskTimestamps;
        const boostFallbackMs = (cfg.boostsLength * 60 + 240) * 1000;
        t.baitIntervalSec = Math.round(randRange(15 * 60, 30 * 60));

        t.nextSellAt = cfg.autoSell ? nowMs + randRange(8 * 60_000, 11 * 60_000) : 0;
        t.nextDailyAt = cfg.autoDaily ? nowMs + randRange(15_000, 120_000) : 0;
        t.nextMoreFishAt = cfg.moreFish ? nowMs + randRange(10_000, 60_000) : 0;
        t.nextMoreTreasuresAt = cfg.moreTreasures ? nowMs + randRange(25_000, 90_000) : 0;
        t.nextBaitAt = (cfg.autoBuyBaits && cfg.bait) ? nowMs + randRange(5 * 60_000, 15 * 60_000) : 0;
        t.nextProfileAt = cfg.autoUpdateInventory ? nowMs + randRange(20_000, 120_000) : 0;
        t.lastAuxActionAt = 0;

        // Keep fallback referenced so boost rebuy cooldown stays consistent
        t.boostFallbackMs = boostFallbackMs;
    }

    _syncTaskSchedulesOnConfigUpdate(state, prevCfg, nextCfg, nowMs = Date.now()) {
        const t = state.taskTimestamps;
        t.boostFallbackMs = (nextCfg.boostsLength * 60 + 240) * 1000;

        if (!nextCfg.autoSell) t.nextSellAt = 0;
        else if (!prevCfg.autoSell || !t.nextSellAt) t.nextSellAt = nowMs + randRange(8 * 60_000, 11 * 60_000);

        if (!nextCfg.autoDaily) t.nextDailyAt = 0;
        else if (!prevCfg.autoDaily || !t.nextDailyAt) t.nextDailyAt = nowMs + randRange(15_000, 90_000);

        if (!nextCfg.moreFish) t.nextMoreFishAt = 0;
        else if (!prevCfg.moreFish || !t.nextMoreFishAt) t.nextMoreFishAt = nowMs + randRange(10_000, 45_000);

        if (!nextCfg.moreTreasures) t.nextMoreTreasuresAt = 0;
        else if (!prevCfg.moreTreasures || !t.nextMoreTreasuresAt) t.nextMoreTreasuresAt = nowMs + randRange(20_000, 60_000);

        if (!nextCfg.autoBuyBaits || !nextCfg.bait) t.nextBaitAt = 0;
        else if (!prevCfg.autoBuyBaits || prevCfg.bait !== nextCfg.bait || !t.nextBaitAt) {
            t.baitIntervalSec = Math.round(randRange(15 * 60, 30 * 60));
            t.nextBaitAt = nowMs + randRange(3 * 60_000, 10 * 60_000);
        }

        if (!nextCfg.autoUpdateInventory) t.nextProfileAt = 0;
        else if (!prevCfg.autoUpdateInventory || !t.nextProfileAt) {
            t.nextProfileAt = nowMs + randRange(20_000, 90_000);
        }
    }

    loadConfig(accNum) {
        return this._getStore(accNum).get();
    }

    saveConfig(accNum, patch) {
        const store = this._getStore(accNum);
        const prev = store.get();
        const incoming = patch && typeof patch === 'object' ? patch : {};

        const merged = {
            ...prev,
            ...incoming,
            breakConfig:
                incoming.breakConfig && typeof incoming.breakConfig === 'object'
                    ? { ...prev.breakConfig, ...incoming.breakConfig }
                    : prev.breakConfig,
        };

        const saved = store.set(merged);

        const key = this._key(accNum);
        if (this.states.has(key)) {
            const state = this.states.get(key);
            state.scheduler.updateConfig(saved.breakConfig);
            this._syncTaskSchedulesOnConfigUpdate(state, prev, saved);

            // If breaks were just disabled while currently in BREAK, resume fishing loop
            if (state.status === 'BREAK' && !saved.breakConfig.enabled) {
                this._clearTimers(state, { keepStagger: true });
                state.status = 'RUNNING';
                this._scheduleLoop(accNum, randRange(1000, 2500));
            }
        }

        return saved;
    }

    async _resolveChannel(client, channelId) {
        if (!client || !channelId) return null;
        let channel = client.channels?.cache?.get(channelId) || null;
        if (!channel && typeof client.channels?.fetch === 'function') {
            try {
                channel = await client.channels.fetch(channelId);
            } catch {
                channel = null;
            }
        }
        return channel;
    }

    _computeNextCooldownMs(cfg, state) {
        const baseSec = cfg.cooldownSec;
        const sigma = Math.min(0.45, baseSec * 0.08);
        const gaussianSec = baseSec + sampleGaussian() * sigma;
        const jitterSec = randRange(0.15, 0.55);
        const delaySec = Math.max(2.2, gaussianSec + jitterSec);
        const extraMs = state.extraBackoffMs || 0;
        state.extraBackoffMs = 0;
        return Math.round(delaySec * 1000 + extraMs);
    }

    _scheduleLoop(accNum, delayMs) {
        const state = this._getState(accNum);
        if (state.status !== 'RUNNING') return;

        if (state.timers.loop) {
            clearTimeout(state.timers.loop);
            state.timers.loop = null;
        }

        const waitMs = Math.max(250, Math.round(delayMs));
        state.timers.loop = safeUnref(setTimeout(() => {
            state.timers.loop = null;
            this._tick(accNum).catch((err) => {
                this._log(state, `[!] Loop error: ${err?.message || err}`);
                if (state.status === 'RUNNING') {
                    this._scheduleLoop(accNum, randRange(4000, 7000));
                }
            });
        }, waitMs));
    }

    _scheduleBreakPoll(accNum, remainingMs) {
        const state = this._getState(accNum);
        if (state.status !== 'BREAK') return;

        if (state.timers.breakPoll) {
            clearTimeout(state.timers.breakPoll);
            state.timers.breakPoll = null;
        }

        const waitMs = Math.min(5000, Math.max(500, Math.round(remainingMs || 1000)));
        state.timers.breakPoll = safeUnref(setTimeout(() => {
            state.timers.breakPoll = null;
            if (state.status !== 'BREAK') return;

            const check = state.scheduler.check(Date.now());
            if (check.onBreak) {
                this._scheduleBreakPoll(accNum, check.remainingMs);
            } else {
                state.status = 'RUNNING';
                this._scheduleLoop(accNum, randRange(1500, 4000));
            }
        }, waitMs));
    }

    async _sendAuxCommand(state, cfg, channel, action) {
        const now = Date.now();
        const t = state.taskTimestamps;
        const boostFallbackMs = (cfg.boostsLength * 60 + 240) * 1000;

        switch (action) {
            case 'sell':
                await channel.sendSlash(VIRTUAL_FISHER_ID, 'sell', 'all');
                if (cfg.autoSell) t.nextSellAt = now + randRange(8 * 60_000, 11 * 60_000);
                this._log(state, '[*] Mengirim /sell all.');
                break;

            case 'daily':
                await channel.sendSlash(VIRTUAL_FISHER_ID, 'daily');
                if (cfg.autoDaily) t.nextDailyAt = now + DAY_MS + randRange(60_000, 5 * 60_000);
                this._log(state, '[*] Mengirim /daily.');
                break;

            case 'profile':
                await channel.sendSlash(VIRTUAL_FISHER_ID, 'profile');
                if (cfg.autoUpdateInventory) t.nextProfileAt = now + randRange(10 * 60_000, 14 * 60_000);
                this._log(state, '[*] Mengirim /profile.');
                break;

            case 'more_fish': {
                const item = `fish${cfg.boostsLength}m`;
                await channel.sendSlash(VIRTUAL_FISHER_ID, 'buy', item);
                if (cfg.moreFish) t.nextMoreFishAt = now + boostFallbackMs + randRange(0, 60_000);
                this._log(state, `[*] Mengirim /buy ${item} (More Fish).`);
                break;
            }

            case 'more_treasures': {
                const item = `treasure${cfg.boostsLength}m`;
                await channel.sendSlash(VIRTUAL_FISHER_ID, 'buy', item);
                if (cfg.moreTreasures) t.nextMoreTreasuresAt = now + boostFallbackMs + randRange(0, 60_000);
                this._log(state, `[*] Mengirim /buy ${item} (More Treasures).`);
                break;
            }

            case 'buy_bait': {
                if (!cfg.bait) break;
                const intervalSec = t.baitIntervalSec || Math.round(randRange(15 * 60, 30 * 60));
                const rawAmount = ((intervalSec / cfg.cooldownSec) - 10) * 0.30;
                const amount = Math.max(10, Math.round(rawAmount / 10) * 10);
                const arg = `${cfg.bait} ${amount}`;
                await channel.sendSlash(VIRTUAL_FISHER_ID, 'buy', arg);
                t.baitIntervalSec = Math.round(randRange(15 * 60, 30 * 60));
                t.nextBaitAt = now + t.baitIntervalSec * 1000;
                this._log(state, `[*] Mengirim /buy ${arg} (Auto Bait).`);
                break;
            }

            default:
                throw new Error(`Unknown action: ${action}`);
        }

        t.lastAuxActionAt = Date.now();
    }

    _pickDueAuxTask(state, cfg, nowMs) {
        const t = state.taskTimestamps;
        if (nowMs - t.lastAuxActionAt < MIN_AUX_GAP_MS) return null;

        if (cfg.moreFish && t.nextMoreFishAt > 0 && nowMs >= t.nextMoreFishAt) {
            return 'more_fish';
        }
        if (cfg.moreTreasures && t.nextMoreTreasuresAt > 0 && nowMs >= t.nextMoreTreasuresAt) {
            return 'more_treasures';
        }
        if (cfg.autoSell && t.nextSellAt > 0 && nowMs >= t.nextSellAt) {
            return 'sell';
        }
        if (cfg.autoDaily && t.nextDailyAt > 0 && nowMs >= t.nextDailyAt) {
            return 'daily';
        }
        if (cfg.autoBuyBaits && cfg.bait && t.nextBaitAt > 0 && nowMs >= t.nextBaitAt) {
            return 'buy_bait';
        }
        if (cfg.autoUpdateInventory && t.nextProfileAt > 0 && nowMs >= t.nextProfileAt) {
            return 'profile';
        }
        return null;
    }

    async _sendFishAction(state, channel) {
        if (
            state.lastMessageRef &&
            state.lastButtonCustomId &&
            typeof state.lastMessageRef.clickButton === 'function'
        ) {
            try {
                await state.lastMessageRef.clickButton(state.lastButtonCustomId);
                return;
            } catch {
                state.lastMessageRef = null;
                state.lastButtonCustomId = null;
            }
        }

        await channel.sendSlash(VIRTUAL_FISHER_ID, 'fish');
    }

    async _tick(accNum) {
        const state = this._getState(accNum);
        if (state.status !== 'RUNNING') return;
        if (state.inFlight) {
            this._scheduleLoop(accNum, 1000);
            return;
        }

        const nowMs = Date.now();
        const breakCheck = state.scheduler.check(nowMs);
        if (breakCheck.onBreak) {
            this._clearTimers(state, { keepStagger: true });
            state.status = 'BREAK';
            this._scheduleBreakPoll(accNum, breakCheck.remainingMs);
            return;
        }

        const cfg = this.loadConfig(accNum);
        if (!cfg.channelId) {
            this._log(state, '[!] Channel ID kosong — menghentikan Auto Fisher.');
            this.stop(accNum);
            return;
        }

        if (!state.client) {
            this._log(state, '[!] Discord client belum siap — mencoba ulang dalam 5s.');
            this._scheduleLoop(accNum, 5000);
            return;
        }

        state.inFlight = true;
        try {
            const channel = await this._resolveChannel(state.client, cfg.channelId);
            if (!channel || typeof channel.sendSlash !== 'function') {
                this._log(state, '[!] Channel tidak ditemukan atau tidak mendukung slash command.');
                if (state.status === 'RUNNING') {
                    this._scheduleLoop(accNum, 10_000);
                }
                return;
            }

            // Re-check status after async channel resolve (in case paused/stopped/CAPTCHA)
            if (state.status !== 'RUNNING') return;

            const dueAux = this._pickDueAuxTask(state, cfg, Date.now());
            if (dueAux) {
                try {
                    await this._sendAuxCommand(state, cfg, channel, dueAux);
                } catch (err) {
                    this._log(state, `[!] Gagal menjalankan ${dueAux}: ${err?.message || err}`);
                    // Push failing task back slightly to avoid tight retry loop
                    const retryAt = Date.now() + 60_000;
                    if (dueAux === 'sell') state.taskTimestamps.nextSellAt = retryAt;
                    if (dueAux === 'daily') state.taskTimestamps.nextDailyAt = retryAt;
                    if (dueAux === 'more_fish') state.taskTimestamps.nextMoreFishAt = retryAt;
                    if (dueAux === 'more_treasures') state.taskTimestamps.nextMoreTreasuresAt = retryAt;
                    if (dueAux === 'buy_bait') state.taskTimestamps.nextBaitAt = retryAt;
                    if (dueAux === 'profile') state.taskTimestamps.nextProfileAt = retryAt;
                }
                if (state.status === 'RUNNING') {
                    this._scheduleLoop(accNum, randRange(1500, 3200));
                }
                return;
            }

            await this._sendFishAction(state, channel);
        } catch (err) {
            this._log(state, `[!] Gagal mengirim aksi fish: ${err?.message || err}`);
            state.extraBackoffMs = Math.min(15_000, (state.extraBackoffMs || 0) + 2500);
        } finally {
            state.inFlight = false;
        }

        if (state.status === 'RUNNING') {
            this._scheduleLoop(accNum, this._computeNextCooldownMs(cfg, state));
        }
    }

    start(accNum, client) {
        const state = this._getState(accNum);
        const cfg = this.loadConfig(accNum);

        if (client) state.client = client;

        if (!state.client) {
            this._log(state, '[!] Gagal start: Discord client tidak tersedia.');
            return { ok: false, error: 'Discord client tidak tersedia.' };
        }
        if (!cfg.channelId) {
            this._log(state, '[!] Gagal start: Channel ID belum diatur.');
            return { ok: false, error: 'Channel ID belum diatur.' };
        }
        if (state.status === 'CAPTCHA_PAUSED') {
            return {
                ok: false,
                error: 'Sedang CAPTCHA_PAUSED — selesaikan CAPTCHA manual di Discord lalu klik Resume.',
            };
        }
        if (state.status === 'RUNNING' || state.status === 'BREAK') {
            return { ok: true, status: state.status, alreadyRunning: true };
        }

        const nowMs = Date.now();
        this._clearTimers(state);
        state.status = 'RUNNING';
        state.startedAt = nowMs;
        state.extraBackoffMs = 0;
        state.lastMessageRef = null;
        state.lastButtonCustomId = null;
        state.scheduler.updateConfig(cfg.breakConfig);
        state.scheduler.reset(nowMs);
        this._initTaskSchedules(state, cfg, nowMs);

        this._log(state, `[*] Auto Fisher dimulai di channel ${cfg.channelId}.`);
        this._scheduleLoop(accNum, randRange(500, 1500));

        return { ok: true, status: state.status };
    }

    stop(accNum) {
        const state = this._getState(accNum);
        this._clearTimers(state);

        const wasStopped = state.status === 'STOPPED';
        state.status = 'STOPPED';
        state.startedAt = 0;
        state.inFlight = false;
        state.extraBackoffMs = 0;
        state.lastMessageRef = null;
        state.lastButtonCustomId = null;
        state.scheduler.reset(Date.now());

        if (!wasStopped) {
            this._log(state, '[*] Auto Fisher dihentikan.');
        }
        return { ok: true, status: 'STOPPED' };
    }

    pause(accNum) {
        const state = this._getState(accNum);
        if (state.status !== 'RUNNING' && state.status !== 'BREAK') {
            return { ok: false, error: `Tidak dapat pause dari status ${state.status}.` };
        }

        this._clearTimers(state, { keepStagger: true });
        state.scheduler.onPauseStart(Date.now());
        state.status = 'PAUSED';
        this._log(state, '[*] Auto Fisher di-pause.');
        return { ok: true, status: 'PAUSED' };
    }

    resume(accNum, client) {
        const state = this._getState(accNum);
        if (client) state.client = client;

        if (!state.client) {
            return { ok: false, error: 'Discord client tidak tersedia.' };
        }

        if (state.status === 'STOPPED') {
            return this.start(accNum, state.client);
        }
        if (state.status === 'RUNNING') {
            return { ok: true, status: 'RUNNING' };
        }
        if (state.status === 'BREAK') {
            return {
                ok: true,
                status: 'BREAK',
                message: 'Sedang dalam jadwal istirahat. Gunakan Skip Break untuk melewati.',
            };
        }

        const wasCaptcha = state.status === 'CAPTCHA_PAUSED';
        state.scheduler.onPauseEnd(Date.now());

        if (wasCaptcha) {
            state.lastMessageRef = null;
            state.lastButtonCustomId = null;
            this._log(state, '[*] Melanjutkan Auto Fisher setelah verifikasi manual.');
        } else {
            this._log(state, '[*] Auto Fisher dilanjutkan.');
        }

        if (!state.startedAt) state.startedAt = Date.now();
        state.status = 'RUNNING';
        this._scheduleLoop(accNum, randRange(1000, 2200));
        return { ok: true, status: 'RUNNING' };
    }

    skipBreak(accNum) {
        const state = this._getState(accNum);
        const skipped = state.scheduler.skipBreak(Date.now());
        if (!skipped) {
            return { ok: false, error: 'Tidak sedang dalam jadwal istirahat.' };
        }

        this._clearTimers(state, { keepStagger: true });
        state.lastMessageRef = null;
        state.lastButtonCustomId = null;
        if (state.status === 'BREAK') {
            state.status = 'RUNNING';
            this._scheduleLoop(accNum, randRange(1000, 2500));
        }
        return { ok: true, status: state.status };
    }

    async triggerAction(accNum, client, action) {
        const allowed = new Set(['sell', 'daily', 'profile', 'more_fish', 'more_treasures']);
        if (!allowed.has(action)) {
            return { ok: false, error: `Aksi tidak dikenal: ${action}` };
        }

        const state = this._getState(accNum);
        if (client) state.client = client;

        if (state.status === 'CAPTCHA_PAUSED') {
            return {
                ok: false,
                error: 'Sedang CAPTCHA_PAUSED — selesaikan verifikasi manual di Discord terlebih dahulu.',
            };
        }

        const cfg = this.loadConfig(accNum);
        if (!cfg.channelId) {
            return { ok: false, error: 'Channel ID belum diatur.' };
        }
        if (!state.client) {
            return { ok: false, error: 'Discord client tidak tersedia.' };
        }

        const channel = await this._resolveChannel(state.client, cfg.channelId);
        if (!channel || typeof channel.sendSlash !== 'function') {
            return { ok: false, error: 'Channel tidak ditemukan atau tidak mendukung slash command.' };
        }

        try {
            await this._sendAuxCommand(state, cfg, channel, action);
            return { ok: true, action };
        } catch (err) {
            const msg = err?.message || String(err);
            this._log(state, `[!] Gagal menjalankan aksi ${action}: ${msg}`);
            return { ok: false, error: msg };
        }
    }

    handleMessage(client, accNum, message) {
        if (!message || !message.author || message.author.id !== VIRTUAL_FISHER_ID) return;

        const cfg = this.loadConfig(accNum);
        const msgChannelId = message.channel?.id || message.channelId || '';
        if (!cfg.channelId || msgChannelId !== cfg.channelId) return;

        // If Discord attached interaction metadata, verify it belongs to this account
        const interactionUserId =
            message.interaction?.user?.id ||
            message.interactionMetadata?.user?.id ||
            null;
        if (interactionUserId && client?.user?.id && interactionUserId !== client.user.id) {
            return;
        }

        const state = this._getState(accNum);
        if (client && !state.client) state.client = client;

        const info = extractMessageInfo(message);
        const fullLower = info.fullText.toLowerCase();
        const titleLower = info.title.toLowerCase();

        // 1. Verification completed notice (do NOT auto-resume; user clicks Resume manually)
        if (fullLower.includes('you may now continue')) {
            this._log(state, '[*] Verifikasi selesai terdeteksi — klik Resume untuk melanjutkan.');
            return;
        }

        // 2. STRICT CAPTCHA DETECTION — pause only, NEVER solve/verify/bypass
        if (isCaptchaMessage(info)) {
            this._clearTimers(state);
            if (state.status === 'RUNNING' || state.status === 'BREAK') {
                state.scheduler.onPauseStart(Date.now());
            }
            state.status = 'CAPTCHA_PAUSED';
            state.lastMessageRef = null;
            state.lastButtonCustomId = null;
            this._log(
                state,
                '[!] CAPTCHA terdeteksi! Fishing di-pause otomatis — silakan selesaikan manual di Discord lalu klik Resume.'
            );
            console.error(`[Fisher][Akun ${accNum}] CAPTCHA detected! Paused for manual verification.`);
            return;
        }

        // 3. Fish catch response
        if (titleLower.includes('you caught')) {
            const nowMs = Date.now();
            state.fishCount += 1;
            state.streak += 1;
            state.lastCatchAt = nowMs;

            const parsed = parseCatchItems(info.description);
            if (parsed.levelUp !== null) {
                state.level = parsed.levelUp;
                this._log(state, `[*] LEVEL UP! Sekarang level ${parsed.levelUp}.`);
            }

            state.recentCatches.unshift({
                at: nowMs,
                summary: parsed.summary,
                items: parsed.items,
            });
            if (state.recentCatches.length > MAX_RECENT_CATCHES) {
                state.recentCatches.length = MAX_RECENT_CATCHES;
            }

            const fishAgainId = findFishAgainButtonId(message.components);
            if (fishAgainId) {
                state.lastMessageRef = message;
                state.lastMessageId = message.id || null;
                state.lastButtonCustomId = fishAgainId;
            }
            return;
        }

        // 4. Profile / Balance / Inventory response
        if (
            titleLower.includes('profile') ||
            titleLower.includes('balance') ||
            titleLower.includes('inventory of')
        ) {
            const stats = parseProfileStats(info.fullText);
            if (stats.balance) state.balance = stats.balance;
            if (stats.level !== null) state.level = stats.level;
            if (stats.balance || stats.level !== null) {
                this._log(
                    state,
                    `[*] Profile diperbarui${stats.balance ? ` | Balance: ${stats.balance}` : ''}${stats.level !== null ? ` | Level: ${stats.level}` : ''}.`
                );
            }
            return;
        }

        // 5. Boost ended notification -> schedule prompt rebuy
        if (
            fullLower.includes('boost ended') ||
            fullLower.includes('boost has ended') ||
            fullLower.includes('boost expired')
        ) {
            if (cfg.moreFish && fullLower.includes('fish')) {
                state.taskTimestamps.nextMoreFishAt = Date.now() + randRange(2000, 8000);
                this._log(state, '[*] More Fish boost berakhir, menjadwalkan beli ulang...');
            }
            if (cfg.moreTreasures && fullLower.includes('treasure')) {
                state.taskTimestamps.nextMoreTreasuresAt = Date.now() + randRange(2000, 8000);
                this._log(state, '[*] More Treasures boost berakhir, menjadwalkan beli ulang...');
            }
            return;
        }

        // 6. Server cooldown warning -> add small backoff delay
        if (fullLower.includes('you must wait')) {
            const waitMatch = /wait\s+(\d+(?:\.\d+)?)\s*(?:s|sec|second)/i.exec(fullLower);
            const parsedMs = waitMatch ? Math.round(Number(waitMatch[1]) * 1000) : 0;
            const addMs = parsedMs > 0 ? parsedMs + randRange(400, 1000) : randRange(1500, 2500);
            state.extraBackoffMs = Math.min(15_000, (state.extraBackoffMs || 0) + addMs);
            this._log(state, `[*] Cooldown server terdeteksi, menambah jeda +${(addMs / 1000).toFixed(1)}s.`);
        }
    }

    initAccount(accNum, client) {
        const state = this._getState(accNum);
        if (client) state.client = client;

        const cfg = this.loadConfig(accNum);
        state.scheduler.updateConfig(cfg.breakConfig);

        if (!cfg.autoStart || !cfg.channelId) return;
        if (state.status !== 'STOPPED') return;

        if (state.timers.stagger) {
            clearTimeout(state.timers.stagger);
            state.timers.stagger = null;
        }

        const idx = Math.max(0, (Number(accNum) || 1) - 1);
        const staggerMs = Math.round(2000 + idx * 1500 + randRange(0, 2000));
        this._log(state, `[*] Auto-start dijadwalkan dalam ${(staggerMs / 1000).toFixed(1)}s.`);

        state.timers.stagger = safeUnref(setTimeout(() => {
            state.timers.stagger = null;
            const latestCfg = this.loadConfig(accNum);
            if (latestCfg.autoStart && latestCfg.channelId && state.status === 'STOPPED') {
                this.start(accNum, state.client);
            }
        }, staggerMs));
    }

    getStatus(accNum, client) {
        const state = this._getState(accNum);
        if (client && !state.client) state.client = client;

        const config = this.loadConfig(accNum);
        const nowMs = Date.now();
        const isActive = state.status === 'RUNNING' || state.status === 'BREAK';
        const uptimeSec =
            state.startedAt > 0 && state.status !== 'STOPPED'
                ? Math.max(0, Math.floor((nowMs - state.startedAt) / 1000))
                : 0;
        const catchPerHour =
            uptimeSec >= 10 && state.fishCount > 0
                ? Math.round((state.fishCount / (uptimeSec / 3600)) * 10) / 10
                : 0;

        return {
            config,
            runtime: {
                status: state.status,
                running: isActive,
                paused: state.status === 'PAUSED',
                onBreak: state.status === 'BREAK',
                captchaPaused: state.status === 'CAPTCHA_PAUSED',
                startedAt: state.startedAt,
                uptimeSec,
                fishCount: state.fishCount,
                streak: state.streak,
                catchPerHour,
                balance: state.balance,
                level: state.level,
                lastCatchAt: state.lastCatchAt,
                breakStatus: state.scheduler.getStatus(nowMs),
                recentCatches: state.recentCatches.slice(),
                logs: state.logs.slice(),
            },
        };
    }

    stopAll() {
        for (const accNum of this.states.keys()) {
            this.stop(accNum);
        }
    }
}

const manager = new FisherManager();

module.exports = {
    manager,
    FisherManager,
    VIRTUAL_FISHER_ID,
    DEFAULT_FISHER_CONFIG,
};
