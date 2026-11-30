'use strict';

const fs = require('fs');
const path = require('path');
const { getStore } = require('../utils/jsonStore');
const {
    BreakScheduler,
    DEFAULT_BREAK_CONFIG,
    normalizeBreakConfig,
    formatDuration,
} = require('./breakScheduler');

const OWO_BOT_ID = '408785106942164992';
const DATA_DIR = path.join(__dirname, '..', 'data');

const MAX_LOGS = 120;
const MAX_RECENT_EVENTS = 30;
const MAX_TRACKED_GAMBLE_MSGS = 100;
const DAILY_INTERVAL_MS = 24 * 60 * 60 * 1000;
const MIN_GLOBAL_GAP_MS = 2200;
const MAX_GLOBAL_GAP_MS = 4500;
const MAX_OWO_BET = 250000;

const VALID_RARITIES = Object.freeze([
    'common',
    'uncommon',
    'rare',
    'epic',
    'mythical',
    'legendary',
    'gem',
    'fabled',
    'special',
    'hidden',
    'distorted',
]);

const RARITY_SHORT_MAP = Object.freeze({
    common: 'c',
    c: 'c',
    uncommon: 'u',
    u: 'u',
    rare: 'r',
    r: 'r',
    epic: 'e',
    e: 'e',
    mythical: 'm',
    m: 'm',
    legendary: 'l',
    l: 'l',
    gem: 'g',
    g: 'g',
    fabled: 'f',
    f: 'f',
    special: 's',
    s: 's',
    hidden: 'h',
    h: 'h',
    distorted: 'd',
    d: 'd',
});

const SHORT_TO_CANONICAL_RARITY = Object.freeze({
    c: 'common',
    u: 'uncommon',
    r: 'rare',
    e: 'epic',
    m: 'mythical',
    l: 'legendary',
    g: 'gem',
    f: 'fabled',
    s: 'special',
    h: 'hidden',
    d: 'distorted',
});

const COMMAND_PRIORITY = Object.freeze([
    'daily',
    'hunt',
    'battle',
    'owoText',
    'pray',
    'curse',
    'cookie',
    'lottery',
    'coinflip',
    'slots',
    'sell',
    'sac',
]);

const DEFAULT_OWO_CONFIG = Object.freeze({
    guildId: '',
    channelId: '',
    prefix: 'owo ',
    autoStart: false,
    shortForm: true,
    commands: Object.freeze({
        hunt: Object.freeze({ enabled: true, minSec: 16, maxSec: 20 }),
        battle: Object.freeze({ enabled: true, minSec: 16, maxSec: 20 }),
        owoText: Object.freeze({ enabled: true, minSec: 11, maxSec: 15 }),
        pray: Object.freeze({ enabled: false, minSec: 310, maxSec: 400, targetUserId: '' }),
        curse: Object.freeze({ enabled: false, minSec: 310, maxSec: 400, targetUserId: '' }),
        daily: Object.freeze({ enabled: true }),
        cookie: Object.freeze({ enabled: false, targetUserId: '' }),
        lottery: Object.freeze({ enabled: false, amount: 1 }),
        sell: Object.freeze({ enabled: false, minSec: 120, maxSec: 240, rarities: Object.freeze(['common', 'uncommon', 'rare']) }),
        sac: Object.freeze({ enabled: false, minSec: 120, maxSec: 240, rarities: Object.freeze(['common', 'uncommon', 'rare']) }),
        coinflip: Object.freeze({ enabled: false, minSec: 18, maxSec: 24, bet: 100, side: 'heads', maxLoss: 5000 }),
        slots: Object.freeze({ enabled: false, minSec: 18, maxSec: 24, bet: 100, maxLoss: 5000 }),
    }),
    breakConfig: Object.freeze({ ...DEFAULT_BREAK_CONFIG }),
});

function cloneDefaultConfig() {
    return {
        guildId: DEFAULT_OWO_CONFIG.guildId,
        channelId: DEFAULT_OWO_CONFIG.channelId,
        prefix: DEFAULT_OWO_CONFIG.prefix,
        autoStart: DEFAULT_OWO_CONFIG.autoStart,
        shortForm: DEFAULT_OWO_CONFIG.shortForm,
        commands: {
            hunt: { ...DEFAULT_OWO_CONFIG.commands.hunt },
            battle: { ...DEFAULT_OWO_CONFIG.commands.battle },
            owoText: { ...DEFAULT_OWO_CONFIG.commands.owoText },
            pray: { ...DEFAULT_OWO_CONFIG.commands.pray },
            curse: { ...DEFAULT_OWO_CONFIG.commands.curse },
            daily: { ...DEFAULT_OWO_CONFIG.commands.daily },
            cookie: { ...DEFAULT_OWO_CONFIG.commands.cookie },
            lottery: { ...DEFAULT_OWO_CONFIG.commands.lottery },
            sell: {
                ...DEFAULT_OWO_CONFIG.commands.sell,
                rarities: [...DEFAULT_OWO_CONFIG.commands.sell.rarities],
            },
            sac: {
                ...DEFAULT_OWO_CONFIG.commands.sac,
                rarities: [...DEFAULT_OWO_CONFIG.commands.sac.rarities],
            },
            coinflip: { ...DEFAULT_OWO_CONFIG.commands.coinflip },
            slots: { ...DEFAULT_OWO_CONFIG.commands.slots },
        },
        breakConfig: normalizeBreakConfig(DEFAULT_BREAK_CONFIG),
    };
}

function normalizeAccNum(accNum) {
    const parsed = Number.parseInt(accNum, 10);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : 1;
}

function clampInt(val, min, max, fallback) {
    const n = Number(val);
    if (!Number.isFinite(n)) return fallback;
    const rounded = Math.round(n);
    if (rounded < min) return min;
    if (rounded > max) return max;
    return rounded;
}

function randomInt(min, max) {
    const lo = Math.ceil(Math.min(min, max));
    const hi = Math.floor(Math.max(min, max));
    return Math.floor(Math.random() * (hi - lo + 1)) + lo;
}

function sanitizeSnowflake(val) {
    const raw = String(val ?? '').trim();
    const match = raw.match(/\d{15,22}/);
    return match ? match[0] : '';
}

function normalizeMinMax(rawObj, defObj, floorSec, ceilSec) {
    const minSec = clampInt(rawObj?.minSec, floorSec, ceilSec, defObj.minSec);
    const maxSec = clampInt(rawObj?.maxSec, minSec, ceilSec, Math.max(minSec, defObj.maxSec));
    return { minSec, maxSec };
}

function normalizeRarities(rawRarities, fallback) {
    const source = Array.isArray(rawRarities)
        ? rawRarities
        : typeof rawRarities === 'string'
            ? rawRarities.split(/[\s,]+/)
            : null;
    if (!source) return [...fallback];

    const out = [];
    const seen = new Set();
    for (const item of source) {
        const key = String(item || '').trim().toLowerCase();
        if (!key) continue;
        const canonical = VALID_RARITIES.includes(key)
            ? key
            : SHORT_TO_CANONICAL_RARITY[key] || null;
        if (canonical && !seen.has(canonical)) {
            seen.add(canonical);
            out.push(canonical);
        }
    }
    return out;
}

function raritiesToShortArgs(rarities) {
    const out = [];
    const seen = new Set();
    for (const r of Array.isArray(rarities) ? rarities : []) {
        const short = RARITY_SHORT_MAP[String(r || '').trim().toLowerCase()];
        if (short && !seen.has(short)) {
            seen.add(short);
            out.push(short);
        }
    }
    return out;
}

function normalizeCoinSide(side) {
    const s = String(side || '').trim().toLowerCase();
    if (s === 'tails' || s === 't') return 'tails';
    return 'heads';
}

function normalizePrefix(prefix) {
    if (typeof prefix !== 'string') return DEFAULT_OWO_CONFIG.prefix;
    if (!prefix.trim()) return DEFAULT_OWO_CONFIG.prefix;
    return prefix.slice(0, 20);
}

function normalizeConfig(raw = {}) {
    const base = cloneDefaultConfig();
    const src = raw && typeof raw === 'object' ? raw : {};
    const cmds = src.commands && typeof src.commands === 'object' ? src.commands : {};

    const huntMM = normalizeMinMax(cmds.hunt, base.commands.hunt, 15, 3600);
    const battleMM = normalizeMinMax(cmds.battle, base.commands.battle, 15, 3600);
    const owoMM = normalizeMinMax(cmds.owoText, base.commands.owoText, 10, 3600);
    const prayMM = normalizeMinMax(cmds.pray, base.commands.pray, 300, 86400);
    const curseMM = normalizeMinMax(cmds.curse, base.commands.curse, 300, 86400);
    const sellMM = normalizeMinMax(cmds.sell, base.commands.sell, 30, 86400);
    const sacMM = normalizeMinMax(cmds.sac, base.commands.sac, 30, 86400);
    const cfMM = normalizeMinMax(cmds.coinflip, base.commands.coinflip, 15, 3600);
    const slotsMM = normalizeMinMax(cmds.slots, base.commands.slots, 15, 3600);

    return {
        guildId: sanitizeSnowflake(src.guildId),
        channelId: sanitizeSnowflake(src.channelId),
        prefix: normalizePrefix(src.prefix),
        autoStart: Boolean(src.autoStart),
        shortForm: src.shortForm !== undefined ? Boolean(src.shortForm) : base.shortForm,
        commands: {
            hunt: {
                enabled: cmds.hunt?.enabled !== undefined ? Boolean(cmds.hunt.enabled) : base.commands.hunt.enabled,
                ...huntMM,
            },
            battle: {
                enabled: cmds.battle?.enabled !== undefined ? Boolean(cmds.battle.enabled) : base.commands.battle.enabled,
                ...battleMM,
            },
            owoText: {
                enabled: cmds.owoText?.enabled !== undefined ? Boolean(cmds.owoText.enabled) : base.commands.owoText.enabled,
                ...owoMM,
            },
            pray: {
                enabled: cmds.pray?.enabled !== undefined ? Boolean(cmds.pray.enabled) : base.commands.pray.enabled,
                ...prayMM,
                targetUserId: sanitizeSnowflake(cmds.pray?.targetUserId),
            },
            curse: {
                enabled: cmds.curse?.enabled !== undefined ? Boolean(cmds.curse.enabled) : base.commands.curse.enabled,
                ...curseMM,
                targetUserId: sanitizeSnowflake(cmds.curse?.targetUserId),
            },
            daily: {
                enabled: cmds.daily?.enabled !== undefined ? Boolean(cmds.daily.enabled) : base.commands.daily.enabled,
            },
            cookie: {
                enabled: cmds.cookie?.enabled !== undefined ? Boolean(cmds.cookie.enabled) : base.commands.cookie.enabled,
                targetUserId: sanitizeSnowflake(cmds.cookie?.targetUserId),
            },
            lottery: {
                enabled: cmds.lottery?.enabled !== undefined ? Boolean(cmds.lottery.enabled) : base.commands.lottery.enabled,
                amount: clampInt(cmds.lottery?.amount, 1, MAX_OWO_BET, base.commands.lottery.amount),
            },
            sell: {
                enabled: cmds.sell?.enabled !== undefined ? Boolean(cmds.sell.enabled) : base.commands.sell.enabled,
                ...sellMM,
                rarities: normalizeRarities(cmds.sell?.rarities, base.commands.sell.rarities),
            },
            sac: {
                enabled: cmds.sac?.enabled !== undefined ? Boolean(cmds.sac.enabled) : base.commands.sac.enabled,
                ...sacMM,
                rarities: normalizeRarities(cmds.sac?.rarities, base.commands.sac.rarities),
            },
            coinflip: {
                enabled: cmds.coinflip?.enabled !== undefined ? Boolean(cmds.coinflip.enabled) : base.commands.coinflip.enabled,
                ...cfMM,
                bet: clampInt(cmds.coinflip?.bet, 1, MAX_OWO_BET, base.commands.coinflip.bet),
                side: normalizeCoinSide(cmds.coinflip?.side),
                maxLoss: clampInt(cmds.coinflip?.maxLoss, 0, 1_000_000_000, base.commands.coinflip.maxLoss),
            },
            slots: {
                enabled: cmds.slots?.enabled !== undefined ? Boolean(cmds.slots.enabled) : base.commands.slots.enabled,
                ...slotsMM,
                bet: clampInt(cmds.slots?.bet, 1, MAX_OWO_BET, base.commands.slots.bet),
                maxLoss: clampInt(cmds.slots?.maxLoss, 0, 1_000_000_000, base.commands.slots.maxLoss),
            },
        },
        breakConfig: normalizeBreakConfig(src.breakConfig || DEFAULT_BREAK_CONFIG),
    };
}

function mergeConfigPatch(existing, patch) {
    const cur = normalizeConfig(existing);
    if (!patch || typeof patch !== 'object') return cur;

    const mergedCommands = { ...cur.commands };
    if (patch.commands && typeof patch.commands === 'object') {
        for (const key of Object.keys(cur.commands)) {
            if (patch.commands[key] && typeof patch.commands[key] === 'object') {
                mergedCommands[key] = {
                    ...cur.commands[key],
                    ...patch.commands[key],
                };
            }
        }
    }

    const mergedBreakConfig = patch.breakConfig && typeof patch.breakConfig === 'object'
        ? { ...cur.breakConfig, ...patch.breakConfig }
        : cur.breakConfig;

    return normalizeConfig({
        ...cur,
        ...patch,
        commands: mergedCommands,
        breakConfig: mergedBreakConfig,
    });
}

function formatPrefixedCommand(prefix, body) {
    const p = normalizePrefix(prefix);
    if (/[a-z0-9]$/i.test(p)) return `${p} ${body}`;
    return `${p}${body}`;
}

function formatTimePrefix(ts = Date.now()) {
    const d = new Date(ts);
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    const ss = String(d.getSeconds()).padStart(2, '0');
    return `[${hh}:${mm}:${ss}]`;
}

function stripZeroWidth(text) {
    return String(text || '').replace(/[\u200b-\u200f\u2060\ufeff]/g, '');
}

function stripMarkdown(text) {
    return stripZeroWidth(text).replace(/[*_~`]/g, '');
}

function extractFullMessageText(message) {
    const parts = [];
    if (message?.content) parts.push(String(message.content));
    if (Array.isArray(message?.embeds)) {
        for (const embed of message.embeds) {
            if (!embed) continue;
            if (embed.author?.name) parts.push(String(embed.author.name));
            if (embed.title) parts.push(String(embed.title));
            if (embed.description) parts.push(String(embed.description));
            if (Array.isArray(embed.fields)) {
                for (const field of embed.fields) {
                    if (field?.name) parts.push(String(field.name));
                    if (field?.value) parts.push(String(field.value));
                }
            }
            if (embed.footer?.text) parts.push(String(embed.footer.text));
        }
    }
    return parts.join('\n');
}

function hasVerifyComponent(message) {
    if (!Array.isArray(message?.components)) return false;
    for (const row of message.components) {
        const items = Array.isArray(row?.components)
            ? row.components
            : Array.isArray(row?.children)
                ? row.children
                : [];
        for (const comp of items) {
            const label = String(comp?.label || '').trim().toLowerCase();
            const url = String(comp?.url || '').trim().toLowerCase();
            if (label === 'verify' || url.includes('owobot.com/captcha')) {
                return true;
            }
        }
    }
    return false;
}

function hasAttachments(message) {
    if (!message?.attachments) return false;
    if (typeof message.attachments.size === 'number') return message.attachments.size > 0;
    if (Array.isArray(message.attachments)) return message.attachments.length > 0;
    return false;
}

function isDmChannel(channel) {
    if (!channel) return false;
    return channel.type === 'DM' || channel.type === 1;
}

function isTargetedAtUser(client, message, isDM, rawText) {
    if (isDM) return true;
    const user = client?.user;
    if (!user) return false;

    const userId = user.id;
    if (userId) {
        if (message?.mentions?.users?.has?.(userId)) return true;
        if (rawText.includes(`<@${userId}>`) || rawText.includes(`<@!${userId}>`)) return true;
    }

    const lower = stripMarkdown(rawText).toLowerCase();
    const memberMe = message?.guild?.members?.me || message?.guild?.me || null;
    const candidates = [
        user.username,
        user.globalName,
        user.displayName,
        memberMe?.nickname,
        memberMe?.displayName,
    ];

    for (const name of candidates) {
        const cleaned = String(name || '').trim().toLowerCase();
        if (cleaned.length >= 2 && lower.includes(cleaned)) {
            return true;
        }
    }
    return false;
}

function isManualVerificationConfirmed(lowerText, isDM) {
    if (lowerText.includes('i have verified that you are human')) return true;
    if (isDM && lowerText.includes('thank you!') && (lowerText.includes('human') || lowerText.includes(':3'))) {
        return true;
    }
    return false;
}

function isCaptchaOrBanPrompt(message, strippedText, lowerText, isDM) {
    if (hasVerifyComponent(message)) return true;

    const phrases = [
        'are you a real human',
        'please complete your captcha',
        'complete your captcha',
        'beep boop',
        'please verify',
        'verify that you are human',
        'owobot.com/captcha',
        'banned from using owo',
        'you have been banned',
        'please dm me with only the following',
    ];
    for (const phrase of phrases) {
        if (lowerText.includes(phrase)) return true;
    }

    const hasWarnEmoji = strippedText.includes('⚠️') || strippedText.includes('⚠');
    if (hasWarnEmoji && (
        lowerText.includes('human') ||
        lowerText.includes('captcha') ||
        lowerText.includes('verify') ||
        hasAttachments(message)
    )) {
        return true;
    }

    if (isDM) {
        if (
            lowerText.includes('captcha') ||
            lowerText.includes('letterword') ||
            (lowerText.includes('verify') && lowerText.includes('human')) ||
            (hasAttachments(message) && (lowerText.includes('human') || lowerText.includes('verify') || lowerText.includes('type')))
        ) {
            return true;
        }
    }

    return false;
}

function parseCowoncyInt(str) {
    if (!str) return null;
    const n = Number.parseInt(String(str).replace(/,/g, ''), 10);
    return Number.isFinite(n) && n >= 0 ? n : null;
}

class OwoManager {
    constructor() {
        this.states = new Map();
    }

    _getConfigFile(accNum) {
        const acc = normalizeAccNum(accNum);
        return path.join(DATA_DIR, `owo_${acc}.json`);
    }

    _getStore(accNum) {
        return getStore(this._getConfigFile(accNum), {
            defaultValue: () => cloneDefaultConfig(),
            indent: 2,
            normalize: (data) => normalizeConfig(data || {}),
        });
    }

    loadConfig(accNum) {
        const store = this._getStore(accNum);
        return normalizeConfig(store.get());
    }

    saveConfig(accNum, patch) {
        const acc = normalizeAccNum(accNum);
        if (!fs.existsSync(DATA_DIR)) {
            fs.mkdirSync(DATA_DIR, { recursive: true });
        }

        const existing = this.loadConfig(acc);
        const next = mergeConfigPatch(existing, patch);
        this._getStore(acc).set(next);

        const state = this.states.get(acc);
        if (state) {
            state.breakScheduler.updateConfig(next.breakConfig);
            if (patch?.commands?.coinflip) {
                state.gambleCapLogged.coinflip = false;
                state.gambleLowCashLogged.coinflip = false;
            }
            if (patch?.commands?.slots) {
                state.gambleCapLogged.slots = false;
                state.gambleLowCashLogged.slots = false;
            }
        }

        return next;
    }

    _ensureState(accNum, client = null) {
        const acc = normalizeAccNum(accNum);
        let state = this.states.get(acc);
        if (!state) {
            const cfg = this.loadConfig(acc);
            state = {
                accNum: acc,
                status: 'STOPPED',
                startedAt: null,
                client: client || null,
                timer: null,
                startDelayTimer: null,
                inFlight: false,
                lastSentAt: 0,
                nextGlobalAllowedAt: 0,
                backoffUntil: 0,
                nextDue: {},
                lastDailyRunAt: {
                    daily: 0,
                    cookie: 0,
                    lottery: 0,
                },
                commandsSent: 0,
                hunts: 0,
                battles: 0,
                owos: 0,
                cowoncy: null,
                netGamble: 0,
                gambleCapLogged: { coinflip: false, slots: false },
                gambleLowCashLogged: { coinflip: false, slots: false },
                processedGambleMsgIds: new Set(),
                logs: [],
                recentEvents: [],
                breakScheduler: null,
            };

            state.breakScheduler = new BreakScheduler(cfg.breakConfig, {
                onBreakStart: (info) => {
                    const ms = info?.durationMs ?? info?.remainingMs ?? 0;
                    const durText = ms > 0 ? formatDuration(ms) : '';
                    const reason = info?.reason || 'break';
                    const msg = durText
                        ? `[*] Masuk mode break (${reason}) selama ${durText}.`
                        : `[*] Masuk mode break (${reason}).`;
                    this._pushLog(state, msg);
                    this._pushEvent(state, 'break_start', msg);
                },
                onBreakEnd: (info) => {
                    if (info?.skipped) return;
                    const reason = info?.reason || 'break';
                    const msg = `[*] Break selesai (${reason}) — melanjutkan farming OwO.`;
                    this._pushLog(state, msg);
                    this._pushEvent(state, 'break_end', msg);
                },
            });

            this.states.set(acc, state);
        } else if (client) {
            state.client = client;
        }
        return state;
    }

    _pushLog(state, message) {
        const line = `${formatTimePrefix()} ${message}`;
        state.logs.push(line);
        if (state.logs.length > MAX_LOGS) {
            state.logs.splice(0, state.logs.length - MAX_LOGS);
        }
    }

    _pushEvent(state, type, message) {
        state.recentEvents.unshift({
            type,
            message,
            at: Date.now(),
        });
        if (state.recentEvents.length > MAX_RECENT_EVENTS) {
            state.recentEvents.length = MAX_RECENT_EVENTS;
        }
    }

    _clearTimers(state) {
        if (state.timer) {
            clearTimeout(state.timer);
            state.timer = null;
        }
        if (state.startDelayTimer) {
            clearTimeout(state.startDelayTimer);
            state.startDelayTimer = null;
        }
    }

    _scheduleNextTick(accNum, delayMs) {
        const state = this.states.get(normalizeAccNum(accNum));
        if (!state) return;
        if (state.status !== 'RUNNING' && state.status !== 'BREAK') return;

        if (state.timer) {
            clearTimeout(state.timer);
            state.timer = null;
        }

        const safeDelay = Math.max(250, Math.round(delayMs || 1000));
        state.timer = setTimeout(() => {
            state.timer = null;
            this._tick(state.accNum).catch((err) => {
                this._pushLog(state, `[!] Loop error: ${err?.message || err}`);
                if (state.status === 'RUNNING' || state.status === 'BREAK') {
                    this._scheduleNextTick(state.accNum, 5000);
                }
            });
        }, safeDelay);
        if (typeof state.timer.unref === 'function') {
            state.timer.unref();
        }
    }

    _initSchedule(cfg, state, now) {
        const nextDue = {};
        let stagger = randomInt(800, 2000);

        for (const key of COMMAND_PRIORITY) {
            if (key === 'daily' || key === 'cookie' || key === 'lottery') {
                const lastRun = state.lastDailyRunAt[key] || 0;
                if (lastRun > 0 && now - lastRun < DAILY_INTERVAL_MS) {
                    nextDue[key] = lastRun + DAILY_INTERVAL_MS;
                } else {
                    nextDue[key] = now + stagger;
                    stagger += randomInt(2500, 4500);
                }
            } else if (key === 'sell' || key === 'sac') {
                const cmdCfg = cfg.commands[key];
                nextDue[key] = now + randomInt(cmdCfg.minSec * 1000, cmdCfg.maxSec * 1000);
            } else {
                nextDue[key] = now + stagger;
                stagger += randomInt(2500, 4500);
            }
        }

        state.nextDue = nextDue;
    }

    _buildCommandContent(cfg, cmdKey) {
        const prefix = cfg.prefix;
        const cmds = cfg.commands;

        switch (cmdKey) {
            case 'hunt':
                return formatPrefixedCommand(prefix, cfg.shortForm ? 'h' : 'hunt');
            case 'battle':
                return formatPrefixedCommand(prefix, cfg.shortForm ? 'b' : 'battle');
            case 'owoText':
                return Math.random() < 0.5 ? 'owo' : 'uwu';
            case 'pray': {
                const target = cmds.pray.targetUserId;
                return formatPrefixedCommand(prefix, target ? `pray <@${target}>` : 'pray');
            }
            case 'curse': {
                const target = cmds.curse.targetUserId;
                return formatPrefixedCommand(prefix, target ? `curse <@${target}>` : 'curse');
            }
            case 'daily':
                return formatPrefixedCommand(prefix, 'daily');
            case 'cookie': {
                const target = cmds.cookie.targetUserId;
                if (!target) return null;
                return formatPrefixedCommand(prefix, `cookie ${target}`);
            }
            case 'lottery':
                return formatPrefixedCommand(prefix, `lottery ${cmds.lottery.amount}`);
            case 'sell': {
                const shorts = raritiesToShortArgs(cmds.sell.rarities);
                if (!shorts.length) return null;
                return formatPrefixedCommand(prefix, `sell ${shorts.join(' ')}`);
            }
            case 'sac': {
                const shorts = raritiesToShortArgs(cmds.sac.rarities);
                if (!shorts.length) return null;
                return formatPrefixedCommand(prefix, `sac ${shorts.join(' ')}`);
            }
            case 'coinflip':
                return formatPrefixedCommand(prefix, `cf ${cmds.coinflip.bet} ${cmds.coinflip.side}`);
            case 'slots':
                return formatPrefixedCommand(prefix, `s ${cmds.slots.bet}`);
            default:
                return null;
        }
    }

    _pickNextCommand(cfg, state, now) {
        let earliestFuture = Infinity;

        for (const key of COMMAND_PRIORITY) {
            const cmdCfg = cfg.commands[key];
            if (!cmdCfg || !cmdCfg.enabled) continue;

            if (key === 'cookie' && !cmdCfg.targetUserId) continue;
            if ((key === 'sell' || key === 'sac') && raritiesToShortArgs(cmdCfg.rarities).length === 0) {
                continue;
            }

            if (key === 'coinflip' || key === 'slots') {
                const maxLoss = cmdCfg.maxLoss || 0;
                const bet = cmdCfg.bet || 100;

                if (maxLoss > 0 && state.netGamble <= -maxLoss) {
                    if (!state.gambleCapLogged[key]) {
                        state.gambleCapLogged[key] = true;
                        const msg = `[!] ${key} dihentikan otomatis: batas rugi maxLoss (${maxLoss.toLocaleString('en-US')}) tercapai (netGamble: ${state.netGamble}).`;
                        this._pushLog(state, msg);
                        this._pushEvent(state, 'gamble_stop', msg);
                    }
                    continue;
                }
                state.gambleCapLogged[key] = false;

                if (state.cowoncy !== null && state.cowoncy < bet) {
                    if (!state.gambleLowCashLogged[key]) {
                        state.gambleLowCashLogged[key] = true;
                        this._pushLog(
                            state,
                            `[!] ${key} dilewati: saldo cowoncy (${state.cowoncy.toLocaleString('en-US')}) < bet (${bet.toLocaleString('en-US')}).`,
                        );
                    }
                    continue;
                }
                state.gambleLowCashLogged[key] = false;
            }

            if (state.nextDue[key] == null) {
                if (key === 'daily' || key === 'cookie' || key === 'lottery') {
                    const lastRun = state.lastDailyRunAt[key] || 0;
                    state.nextDue[key] = lastRun > 0 && now - lastRun < DAILY_INTERVAL_MS
                        ? lastRun + DAILY_INTERVAL_MS
                        : now;
                } else {
                    state.nextDue[key] = now;
                }
            }

            const dueAt = state.nextDue[key];
            if (dueAt <= now) {
                return { cmdKey: key, earliestFuture: now };
            }
            if (dueAt < earliestFuture) {
                earliestFuture = dueAt;
            }
        }

        return { cmdKey: null, earliestFuture };
    }

    async _resolveChannel(client, channelId) {
        if (!client || !channelId) return null;
        let channel = client.channels?.cache?.get?.(channelId) || null;
        if (!channel && typeof client.channels?.fetch === 'function') {
            channel = await client.channels.fetch(channelId).catch(() => null);
        }
        return channel && typeof channel.send === 'function' ? channel : null;
    }

    async _tick(accNum) {
        const state = this.states.get(normalizeAccNum(accNum));
        if (!state) return;
        if (state.status !== 'RUNNING' && state.status !== 'BREAK') return;

        if (state.inFlight) {
            this._scheduleNextTick(state.accNum, 1000);
            return;
        }

        const now = Date.now();
        const cfg = this.loadConfig(state.accNum);

        if (!cfg.channelId) {
            this._pushLog(state, '[!] Channel ID OwO belum diatur — bot dihentikan.');
            this.stop(state.accNum);
            return;
        }

        if (!state.client || !state.client.user) {
            this._scheduleNextTick(state.accNum, 5000);
            return;
        }

        const breakCheck = state.breakScheduler.check(now);
        if (breakCheck.onBreak) {
            state.status = 'BREAK';
            const waitMs = Math.min(Math.max(breakCheck.remainingMs || 1000, 500), 15000);
            this._scheduleNextTick(state.accNum, waitMs);
            return;
        }
        if (state.status === 'BREAK') {
            state.status = 'RUNNING';
        }

        const earliestAllowed = Math.max(state.nextGlobalAllowedAt || 0, state.backoffUntil || 0);
        if (now < earliestAllowed) {
            this._scheduleNextTick(state.accNum, (earliestAllowed - now) + randomInt(50, 250));
            return;
        }

        const { cmdKey, earliestFuture } = this._pickNextCommand(cfg, state, now);
        if (!cmdKey) {
            const waitMs = Number.isFinite(earliestFuture)
                ? Math.min(Math.max((earliestFuture - now) + randomInt(50, 250), 300), 15000)
                : 10000;
            this._scheduleNextTick(state.accNum, waitMs);
            return;
        }

        const content = this._buildCommandContent(cfg, cmdKey);
        if (!content) {
            state.nextDue[cmdKey] = now + 30000;
            this._scheduleNextTick(state.accNum, 1000);
            return;
        }

        state.inFlight = true;
        try {
            const channel = await this._resolveChannel(state.client, cfg.channelId);
            if (!channel) {
                this._pushLog(state, `[!] Channel ${cfg.channelId} tidak ditemukan atau tidak bisa diakses.`);
                state.backoffUntil = Date.now() + 15000;
                return;
            }

            // Re-check state after async fetch (could have been stopped/paused/captcha'd)
            if (state.status !== 'RUNNING') {
                return;
            }

            await channel.send(content);

            const sentAt = Date.now();
            state.lastSentAt = sentAt;
            state.nextGlobalAllowedAt = sentAt + randomInt(MIN_GLOBAL_GAP_MS, MAX_GLOBAL_GAP_MS);
            state.commandsSent += 1;

            if (cmdKey === 'hunt') state.hunts += 1;
            else if (cmdKey === 'battle') state.battles += 1;
            else if (cmdKey === 'owoText') state.owos += 1;

            if (cmdKey === 'daily' || cmdKey === 'cookie' || cmdKey === 'lottery') {
                state.lastDailyRunAt[cmdKey] = sentAt;
                state.nextDue[cmdKey] = sentAt + DAILY_INTERVAL_MS + randomInt(30000, 180000);
            } else {
                const cmdCfg = cfg.commands[cmdKey];
                state.nextDue[cmdKey] = sentAt + randomInt(cmdCfg.minSec * 1000, cmdCfg.maxSec * 1000);
            }

            this._pushLog(state, `[>] ${content}`);
        } catch (err) {
            const code = err?.code;
            const errMsg = err?.message || String(err);
            this._pushLog(state, `[!] Gagal mengirim '${content}': ${errMsg}`);
            if (code === 50001 || code === 50013 || code === 10003) {
                state.backoffUntil = Date.now() + 30000;
            } else {
                state.backoffUntil = Date.now() + randomInt(5000, 10000);
            }
        } finally {
            state.inFlight = false;
            if (state.status === 'RUNNING' || state.status === 'BREAK') {
                const nowAfter = Date.now();
                const targetAt = Math.max(state.nextGlobalAllowedAt || 0, state.backoffUntil || 0);
                const delay = targetAt > nowAfter ? (targetAt - nowAfter) + randomInt(50, 200) : 1000;
                this._scheduleNextTick(state.accNum, delay);
            }
        }
    }

    start(accNum, client) {
        const acc = normalizeAccNum(accNum);
        const cfg = this.loadConfig(acc);
        const state = this._ensureState(acc, client);

        if (!state.client) {
            return { ok: false, error: 'Discord client belum tersedia untuk akun ini.' };
        }
        if (!cfg.channelId) {
            return { ok: false, error: 'Channel ID OwO belum dikonfigurasi.' };
        }
        if (state.status === 'CAPTCHA_PAUSED') {
            return {
                ok: false,
                error: 'Bot sedang CAPTCHA_PAUSED — selesaikan verifikasi manual di Discord lalu klik Resume.',
            };
        }
        if (state.status === 'RUNNING' || state.status === 'BREAK') {
            return { ok: true, alreadyRunning: true, status: this.getStatus(acc, state.client) };
        }

        const now = Date.now();
        this._clearTimers(state);
        state.breakScheduler.updateConfig(cfg.breakConfig);
        state.breakScheduler.reset(now);
        state.status = 'RUNNING';
        state.startedAt = now;
        state.inFlight = false;
        state.backoffUntil = 0;
        state.nextGlobalAllowedAt = now + randomInt(500, 1500);
        state.gambleCapLogged = { coinflip: false, slots: false };
        state.gambleLowCashLogged = { coinflip: false, slots: false };
        this._initSchedule(cfg, state, now);

        const msg = `[*] OwO farming dimulai di channel ${cfg.channelId}.`;
        this._pushLog(state, msg);
        this._pushEvent(state, 'start', msg);

        this._scheduleNextTick(acc, randomInt(800, 1800));
        return { ok: true, status: this.getStatus(acc, state.client) };
    }

    stop(accNum) {
        const acc = normalizeAccNum(accNum);
        const state = this._ensureState(acc);
        const wasActive = state.status !== 'STOPPED';

        this._clearTimers(state);
        state.status = 'STOPPED';
        state.startedAt = null;
        state.inFlight = false;
        state.backoffUntil = 0;
        state.breakScheduler.reset(Date.now());

        if (wasActive) {
            const msg = '[*] OwO farming dihentikan.';
            this._pushLog(state, msg);
            this._pushEvent(state, 'stop', msg);
        }

        return { ok: true, status: this.getStatus(acc) };
    }

    pause(accNum) {
        const acc = normalizeAccNum(accNum);
        const state = this._ensureState(acc);

        if (state.status === 'STOPPED') {
            return { ok: false, error: 'OwO farming belum berjalan.' };
        }
        if (state.status === 'CAPTCHA_PAUSED') {
            return { ok: false, error: 'Bot sedang CAPTCHA_PAUSED — selesaikan verifikasi manual lalu Resume.' };
        }
        if (state.status === 'PAUSED') {
            return { ok: true, alreadyPaused: true, status: this.getStatus(acc) };
        }

        this._clearTimers(state);
        state.status = 'PAUSED';
        state.breakScheduler.onPauseStart(Date.now());

        const msg = '[*] OwO farming di-pause.';
        this._pushLog(state, msg);
        this._pushEvent(state, 'pause', msg);

        return { ok: true, status: this.getStatus(acc) };
    }

    resume(accNum, client) {
        const acc = normalizeAccNum(accNum);
        const state = this._ensureState(acc, client);

        if (state.status === 'STOPPED') {
            return this.start(acc, client || state.client);
        }
        if (state.status === 'BREAK') {
            this.skipBreak(acc);
            return { ok: true, status: this.getStatus(acc, state.client) };
        }
        if (state.status === 'RUNNING') {
            return { ok: true, alreadyRunning: true, status: this.getStatus(acc, state.client) };
        }

        const wasCaptcha = state.status === 'CAPTCHA_PAUSED';
        const now = Date.now();
        const cfg = this.loadConfig(acc);

        if (!state.client) {
            return { ok: false, error: 'Discord client belum tersedia untuk akun ini.' };
        }
        if (!cfg.channelId) {
            return { ok: false, error: 'Channel ID OwO belum dikonfigurasi.' };
        }

        state.breakScheduler.updateConfig(cfg.breakConfig);
        state.breakScheduler.onPauseEnd(now);
        state.status = 'RUNNING';
        if (!state.startedAt) state.startedAt = now;
        state.backoffUntil = 0;
        state.nextGlobalAllowedAt = now + randomInt(2000, 3800);

        const msg = wasCaptcha
            ? '[*] OwO farming dilanjutkan setelah verifikasi manual CAPTCHA.'
            : '[*] OwO farming dilanjutkan.';
        this._pushLog(state, msg);
        this._pushEvent(state, 'resume', msg);

        this._scheduleNextTick(acc, randomInt(2000, 3800));
        return { ok: true, status: this.getStatus(acc, state.client) };
    }

    skipBreak(accNum) {
        const acc = normalizeAccNum(accNum);
        const state = this._ensureState(acc);
        const now = Date.now();
        const skipped = state.breakScheduler.skipBreak(now);

        if (!skipped) {
            return { ok: false, skipped: false, error: 'Akun tidak sedang dalam mode break.' };
        }

        if (state.status === 'BREAK') {
            state.status = 'RUNNING';
            state.nextGlobalAllowedAt = now + randomInt(1000, 2200);
            const msg = '[*] Break di-skip manual — melanjutkan farming OwO.';
            this._pushLog(state, msg);
            this._pushEvent(state, 'break_skip', msg);
            this._scheduleNextTick(acc, randomInt(1000, 2200));
        }

        return { ok: true, skipped: true, status: this.getStatus(acc) };
    }

    async triggerAction(accNum, client, action) {
        const acc = normalizeAccNum(accNum);
        const state = this._ensureState(acc, client);
        const cfg = this.loadConfig(acc);
        const act = String(action || '').trim().toLowerCase();

        if (state.status === 'CAPTCHA_PAUSED') {
            return {
                ok: false,
                error: 'CAPTCHA sedang aktif — selesaikan verifikasi manual di Discord lalu klik Resume terlebih dahulu.',
            };
        }

        if (!state.client) {
            return { ok: false, error: 'Discord client belum tersedia untuk akun ini.' };
        }
        if (!cfg.channelId) {
            return { ok: false, error: 'Channel ID OwO belum dikonfigurasi.' };
        }

        let content = null;
        switch (act) {
            case 'hunt':
                content = formatPrefixedCommand(cfg.prefix, cfg.shortForm ? 'h' : 'hunt');
                break;
            case 'battle':
                content = formatPrefixedCommand(cfg.prefix, cfg.shortForm ? 'b' : 'battle');
                break;
            case 'daily':
                content = formatPrefixedCommand(cfg.prefix, 'daily');
                break;
            case 'cash':
                content = formatPrefixedCommand(cfg.prefix, 'cash');
                break;
            case 'zoo':
                content = formatPrefixedCommand(cfg.prefix, 'zoo');
                break;
            case 'inv':
                content = formatPrefixedCommand(cfg.prefix, 'inv');
                break;
            case 'sell': {
                const shorts = raritiesToShortArgs(cfg.commands.sell.rarities);
                const argStr = shorts.length ? shorts.join(' ') : 'c u r';
                content = formatPrefixedCommand(cfg.prefix, `sell ${argStr}`);
                break;
            }
            default:
                return { ok: false, error: `Action '${action}' tidak didukung.` };
        }

        try {
            const channel = await this._resolveChannel(state.client, cfg.channelId);
            if (!channel) {
                return { ok: false, error: `Channel ${cfg.channelId} tidak ditemukan atau tidak bisa diakses.` };
            }

            await channel.send(content);

            const sentAt = Date.now();
            state.lastSentAt = sentAt;
            state.nextGlobalAllowedAt = Math.max(
                state.nextGlobalAllowedAt || 0,
                sentAt + randomInt(MIN_GLOBAL_GAP_MS, MAX_GLOBAL_GAP_MS),
            );
            state.commandsSent += 1;

            if (act === 'hunt') {
                state.hunts += 1;
                state.nextDue.hunt = sentAt + randomInt(cfg.commands.hunt.minSec * 1000, cfg.commands.hunt.maxSec * 1000);
            } else if (act === 'battle') {
                state.battles += 1;
                state.nextDue.battle = sentAt + randomInt(cfg.commands.battle.minSec * 1000, cfg.commands.battle.maxSec * 1000);
            } else if (act === 'daily') {
                state.lastDailyRunAt.daily = sentAt;
                state.nextDue.daily = sentAt + DAILY_INTERVAL_MS + randomInt(30000, 180000);
            } else if (act === 'sell') {
                state.nextDue.sell = sentAt + randomInt(cfg.commands.sell.minSec * 1000, cfg.commands.sell.maxSec * 1000);
            }

            this._pushLog(state, `[>] (manual) ${content}`);
            this._pushEvent(state, 'action', `Manual action: ${content}`);
            return { ok: true, action: act, sent: content, status: this.getStatus(acc, state.client) };
        } catch (err) {
            const errMsg = err?.message || String(err);
            this._pushLog(state, `[!] Gagal manual action '${act}': ${errMsg}`);
            return { ok: false, error: errMsg };
        }
    }

    _recordGambleOutcome(state, msgId, gameName, delta) {
        if (!Number.isFinite(delta)) return;
        if (msgId) {
            if (state.processedGambleMsgIds.has(msgId)) return;
            state.processedGambleMsgIds.add(msgId);
            if (state.processedGambleMsgIds.size > MAX_TRACKED_GAMBLE_MSGS) {
                const oldest = state.processedGambleMsgIds.values().next().value;
                state.processedGambleMsgIds.delete(oldest);
            }
        }

        state.netGamble += delta;
        if (state.cowoncy !== null) {
            state.cowoncy = Math.max(0, state.cowoncy + delta);
        }

        const sign = delta >= 0 ? '+' : '';
        const netSign = state.netGamble >= 0 ? '+' : '';
        const summary = `${gameName}: ${sign}${delta.toLocaleString('en-US')} cowoncy (net: ${netSign}${state.netGamble.toLocaleString('en-US')})`;
        this._pushLog(state, `[$] ${summary}`);
        this._pushEvent(state, delta >= 0 ? 'gamble_win' : 'gamble_loss', summary);
    }

    handleMessage(client, accNum, message) {
        if (!message || !message.author || message.author.id !== OWO_BOT_ID) return;

        const acc = normalizeAccNum(accNum);
        const cfg = this.loadConfig(acc);
        const isDM = isDmChannel(message.channel);

        if (!isDM && (!cfg.channelId || message.channel?.id !== cfg.channelId)) {
            return;
        }

        const state = this._ensureState(acc, client);
        const rawText = extractFullMessageText(message);
        const strippedText = stripZeroWidth(rawText);
        const lowerText = strippedText.toLowerCase();
        const plainText = stripMarkdown(rawText);
        const plainLower = plainText.toLowerCase();

        const targeted = isTargetedAtUser(state.client || client, message, isDM, rawText);
        if (!targeted) return;

        // 1. Manual verification confirmed (NEVER auto-resume — only log reminder)
        if (isManualVerificationConfirmed(lowerText, isDM)) {
            const msg = '[*] Verifikasi manual terdeteksi — klik Resume untuk melanjutkan.';
            this._pushLog(state, msg);
            this._pushEvent(state, 'captcha_verified', msg);
            return;
        }

        // 2. STRICT CAPTCHA / verification / ban detection — ONLY pause & alert user
        if (isCaptchaOrBanPrompt(message, strippedText, lowerText, isDM)) {
            const alreadyCaptchaPaused = state.status === 'CAPTCHA_PAUSED';
            this._clearTimers(state);
            if (!alreadyCaptchaPaused) {
                state.breakScheduler.onPauseStart(Date.now());
            }
            state.status = 'CAPTCHA_PAUSED';

            const msg = '[!] OwO CAPTCHA / verifikasi terdeteksi! Bot di-pause otomatis — selesaikan manual di Discord lalu klik Resume.';
            this._pushLog(state, msg);
            this._pushEvent(state, 'captcha', msg);
            console.error(`[OwO][Akun ${acc}] CAPTCHA/verification detected! Paused for manual verification.`);
            return;
        }

        // 3. Cowoncy balance parsing (e.g. "you currently have __12,345__ cowoncy")
        const cashMatch = plainText.match(/you currently have\s+([\d,]+)\s+cowoncy/i);
        if (cashMatch) {
            const parsed = parseCowoncyInt(cashMatch[1]);
            if (parsed !== null) {
                state.cowoncy = parsed;
                const msg = `Saldo cowoncy: ${parsed.toLocaleString('en-US')}`;
                this._pushEvent(state, 'cash', msg);
            }
        }

        // 4. Coinflip win/loss parsing
        if (plainLower.includes('chose') && plainLower.includes('spent')) {
            const spentMatch = plainText.match(/spent\s+(?:<:cowoncy:\d+>\s*)?([\d,]+)/i);
            const spent = parseCowoncyInt(spentMatch?.[1]);

            if (spent !== null && (plainLower.includes('and you lost it all') || plainLower.includes('lost it all'))) {
                this._recordGambleOutcome(state, message.id, 'Coinflip', -spent);
            } else if (spent !== null && plainLower.includes('you won')) {
                const wonMatch = plainText.match(/you won\s+(?:<:cowoncy:\d+>\s*)?([\d,]+)/i);
                const won = parseCowoncyInt(wonMatch?.[1]);
                if (won !== null) {
                    this._recordGambleOutcome(state, message.id, 'Coinflip', won - spent);
                }
            }
        }

        // 5. Slots win/loss parsing
        if (plainLower.includes('slots') && plainLower.includes('bet')) {
            const betMatch = plainText.match(/bet\s+(?:<:cowoncy:\d+>\s*)?([\d,]+)/i);
            const bet = parseCowoncyInt(betMatch?.[1]);

            if (bet !== null && plainLower.includes('and won nothing')) {
                this._recordGambleOutcome(state, message.id, 'Slots', -bet);
            } else if (bet !== null && plainLower.includes('and won')) {
                const wonMatch = plainText.match(/and won\s+(?:<:cowoncy:\d+>\s*)?([\d,]+)/i);
                const won = parseCowoncyInt(wonMatch?.[1]);
                if (won !== null) {
                    this._recordGambleOutcome(state, message.id, 'Slots', won - bet);
                }
            }
        }

        // 6. Cooldown / slowdown detection -> add 5-10s extra backoff
        if (
            plainLower.includes('please slow down') ||
            plainLower.includes('slow down~') ||
            (plainLower.includes('wait') && (
                plainLower.includes('second') ||
                plainLower.includes('cooldown') ||
                plainLower.includes('please wait') ||
                plainLower.includes('you must wait')
            ))
        ) {
            const backoffMs = randomInt(5000, 10000);
            const until = Date.now() + backoffMs;
            state.backoffUntil = Math.max(state.backoffUntil || 0, until);
            state.nextGlobalAllowedAt = Math.max(state.nextGlobalAllowedAt || 0, until);
            this._pushLog(state, `[*] OwO cooldown terdeteksi — backoff ${(backoffMs / 1000).toFixed(1)}s.`);
        }
    }

    initAccount(accNum, client) {
        const acc = normalizeAccNum(accNum);
        const cfg = this.loadConfig(acc);
        const state = this._ensureState(acc, client);

        if (!cfg.autoStart || !cfg.channelId) {
            return false;
        }
        if (state.status !== 'STOPPED' || state.startDelayTimer) {
            return false;
        }

        const staggerMs = ((acc - 1) * 2000) + randomInt(1500, 4000);
        this._pushLog(state, `[*] Auto-start dijadwalkan dalam ${(staggerMs / 1000).toFixed(1)}s.`);

        state.startDelayTimer = setTimeout(() => {
            state.startDelayTimer = null;
            if (state.status === 'STOPPED') {
                this.start(acc, state.client);
            }
        }, staggerMs);
        if (typeof state.startDelayTimer.unref === 'function') {
            state.startDelayTimer.unref();
        }
        return true;
    }

    getStatus(accNum, client) {
        const acc = normalizeAccNum(accNum);
        const cfg = this.loadConfig(acc);
        const state = this._ensureState(acc, client);
        const now = Date.now();

        const breakStatus = state.breakScheduler.getStatus(now);
        const isActive = state.status === 'RUNNING' || state.status === 'BREAK';
        const uptimeSec = state.startedAt && state.status !== 'STOPPED'
            ? Math.max(0, Math.floor((now - state.startedAt) / 1000))
            : 0;

        return {
            config: cfg,
            runtime: {
                status: state.status,
                running: isActive,
                paused: state.status === 'PAUSED',
                onBreak: state.status === 'BREAK',
                captchaPaused: state.status === 'CAPTCHA_PAUSED',
                startedAt: state.startedAt,
                uptimeSec,
                commandsSent: state.commandsSent,
                hunts: state.hunts,
                battles: state.battles,
                owos: state.owos,
                cowoncy: state.cowoncy,
                netGamble: state.netGamble,
                breakStatus,
                recentEvents: state.recentEvents.slice(),
                logs: state.logs.slice(),
            },
        };
    }

    stopAll() {
        for (const [acc, state] of this.states.entries()) {
            this._clearTimers(state);
            if (state.status !== 'STOPPED') {
                state.status = 'STOPPED';
                state.startedAt = null;
                state.inFlight = false;
                state.backoffUntil = 0;
                state.breakScheduler.reset(Date.now());
                this._pushLog(state, '[*] OwO farming dihentikan (stopAll).');
            }
            this.states.set(acc, state);
        }
    }
}

const manager = new OwoManager();

module.exports = {
    manager,
    OwoManager,
    OWO_BOT_ID,
    DEFAULT_OWO_CONFIG,
};
