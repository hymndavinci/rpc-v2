'use strict';

/**
 * fisherManager.js — Per-account Virtual Fisher automation manager using
 * bunnyjellycat's discord.js-selfbot-v13 clients.
 *
 * CAPTCHA POLICY:
 *   Default: never solves, OCRs, auto-verifies, or bypasses CAPTCHAs. When a
 *   CAPTCHA or anti-bot prompt is detected, automation immediately pauses into
 *   CAPTCHA_PAUSED and emits console.error so the user handles it manually.
 *
 *   Opt-in (`captchaAutoSolve`): text-based CAPTCHA codes are extracted
 *   directly from the prompt without OCR, while image CAPTCHAs are OCR'd by
 *   farming/captchaSolver.js (requires an OCR.SPACE API key). The best
 *   candidate code is submitted with `/verify <code>`, wrong answers fall back
 *   to the next candidate, and exhausted candidates trigger `/verify regen` up
 *   to MAX_CAPTCHA_REGENS times. If everything fails, it falls back to the
 *   same manual CAPTCHA_PAUSED state. Fishing stays paused for the whole
 *   attempt.
 */

const path = require('path');
const { getStore } = require('../utils/jsonStore');
const {
    DEFAULT_BREAK_CONFIG,
    normalizeBreakConfig,
    formatDuration,
    BreakScheduler,
} = require('./breakScheduler');
const { solveCaptchaImage, extractCaptchaCodeFromText } = require('./captchaSolver');

const VIRTUAL_FISHER_ID = '574652751745777665';

const DATA_DIR = path.join(__dirname, '..', 'data');
const MAX_RECENT_CATCHES = 30;
const MAX_LOGS = 120;
const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_AUX_GAP_MS = 10_000;

// Virtual Fisher membatasi /verify regen sebanyak 5 kali per tantangan.
const MAX_CAPTCHA_REGENS = 5;
// Batas jawaban berbeda per gambar sebelum regen.
const MAX_CAPTCHA_CODES = 4;
// Jeda tunggu balasan setelah mengirim kode / regen (ms).
const CAPTCHA_REPLY_TIMEOUT_MS = 25_000;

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
    captchaAutoSolve: false,
    ocrApiKey: '',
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
        captchaAutoSolve: Boolean(src.captchaAutoSolve),
        ocrApiKey: typeof src.ocrApiKey === 'string' ? src.ocrApiKey.trim().slice(0, 128) : '',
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

function stripZeroWidth(text) {
    return String(text || '').replace(/[\u200B-\u200D\u2060\uFEFF]/g, '');
}

function stripMarkdown(text) {
    return stripZeroWidth(text)
        .replace(/<a?:[^:>]+:\d+>/g, ' ')
        .replace(/[`*_~]+/g, '')
        .replace(/^#+\s*/gm, '')
        .replace(/\s+/g, ' ')
        .trim();
}

function pushMediaUrl(list, media) {
    if (!media || typeof media !== 'object') return false;
    const url = media.url || media.proxy_url || media.proxyURL || media.proxyUrl;
    if (typeof url !== 'string' || !url) return false;
    if (!list.includes(url)) list.push(url);
    return true;
}

function walkComponents(components, out = { buttons: [], texts: [], mediaUrls: [], hasMedia: false, hasThumbnail: false, hasSelectMenu: false }) {
    if (!Array.isArray(components)) return out;
    for (const comp of components) {
        if (!comp || typeof comp !== 'object') continue;
        const type = comp.type;

        if (type === 2 || type === 'BUTTON') {
            out.buttons.push(comp);
        }

        // Discord Components V2 TextDisplayComponent (API type 10, discord.js-selfbot-v13 string 'TEXT_DISPLAY')
        if ((type === 10 || type === 'TEXT_DISPLAY') && typeof comp.content === 'string' && comp.content.trim()) {
            out.texts.push(comp.content);
        }

        // Select menus (API types 3, 5, 6, 7, 8 or '*_SELECT')
        if (
            type === 3 || type === 5 || type === 6 || type === 7 || type === 8 ||
            (typeof type === 'string' && type.includes('SELECT'))
        ) {
            out.hasSelectMenu = true;
            if (typeof comp.placeholder === 'string' && comp.placeholder.trim()) {
                out.texts.push(comp.placeholder);
            }
            if (Array.isArray(comp.options)) {
                for (const opt of comp.options) {
                    if (!opt || typeof opt !== 'object') continue;
                    if (typeof opt.label === 'string' && opt.label.trim()) out.texts.push(opt.label);
                    if (typeof opt.description === 'string' && opt.description.trim()) out.texts.push(opt.description);
                }
            }
        }

        // Discord Components V2 ThumbnailComponent (API type 11, discord.js-selfbot-v13 'THUMBNAIL')
        if (type === 11 || type === 'THUMBNAIL') {
            if (comp.media && (comp.media.url || comp.media.proxy_url || comp.media.proxyURL)) {
                out.hasThumbnail = true;
                pushMediaUrl(out.mediaUrls, comp.media);
            }
            if (typeof comp.description === 'string' && comp.description.trim()) {
                out.texts.push(comp.description);
            }
        }

        // Discord Components V2 MediaGalleryComponent (API type 12, discord.js-selfbot-v13 'MEDIA_GALLERY')
        if ((type === 12 || type === 'MEDIA_GALLERY') && Array.isArray(comp.items)) {
            for (const item of comp.items) {
                if (!item || typeof item !== 'object') continue;
                if (item.media && (item.media.url || item.media.proxy_url || item.media.proxyURL)) {
                    out.hasMedia = true;
                    pushMediaUrl(out.mediaUrls, item.media);
                }
                if (typeof item.description === 'string' && item.description.trim()) {
                    out.texts.push(item.description);
                }
            }
        }

        // Discord Components V2 FileComponent (API type 13, discord.js-selfbot-v13 'FILE')
        if (type === 13 || type === 'FILE') {
            if (comp.file && (comp.file.url || comp.file.proxy_url || comp.file.proxyURL)) {
                out.hasMedia = true;
                pushMediaUrl(out.mediaUrls, comp.file);
            }
        }

        if (Array.isArray(comp.components) && comp.components.length > 0) {
            walkComponents(comp.components, out);
        }

        if (comp.accessory && typeof comp.accessory === 'object') {
            walkComponents([comp.accessory], out);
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
    const walked = walkComponents(message.components);
    const compTexts = walked.texts;

    let title = '';
    let description = '';
    const textParts = [];
    let hasImage = walked.hasMedia;
    let hasThumbnail = walked.hasThumbnail;
    const imageUrls = Array.isArray(walked.mediaUrls) ? [...walked.mediaUrls] : [];

    if (content) textParts.push(content);

    if (message.attachments) {
        const size = typeof message.attachments.size === 'number'
            ? message.attachments.size
            : (Array.isArray(message.attachments) ? message.attachments.length : 0);
        if (size > 0) hasImage = true;

        const attachmentList = Array.isArray(message.attachments)
            ? message.attachments
            : (typeof message.attachments.values === 'function'
                ? Array.from(message.attachments.values())
                : []);
        for (const attachment of attachmentList) {
            if (!attachment || typeof attachment !== 'object') continue;
            const url = attachment.url || attachment.proxy_url || attachment.proxyURL;
            if (typeof url === 'string' && url && !imageUrls.includes(url)) {
                imageUrls.push(url);
            }
        }
    }

    for (const embed of embeds) {
        if (!embed || typeof embed !== 'object') continue;
        const eTitle = typeof embed.title === 'string' ? embed.title : '';
        const eDesc = typeof embed.description === 'string' ? embed.description : '';
        const eAuthor = embed.author && typeof embed.author.name === 'string' ? embed.author.name : '';
        const eFooter = embed.footer && typeof embed.footer.text === 'string' ? embed.footer.text : '';

        if (embed.image?.url || embed.image?.proxy_url || embed.image?.proxyURL) {
            hasImage = true;
            pushMediaUrl(imageUrls, embed.image);
        }
        if (embed.thumbnail?.url || embed.thumbnail?.proxy_url || embed.thumbnail?.proxyURL) {
            hasThumbnail = true;
            pushMediaUrl(imageUrls, embed.thumbnail);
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
            const cleanedComp = stripZeroWidth(joinedComp);
            const idx = cleanedComp.toLowerCase().indexOf('you caught');
            if (idx !== -1) {
                title = 'You caught:';
                description = cleanedComp.slice(idx + 'you caught'.length).replace(/^[:*\s\n]+/, '');
            } else {
                const firstLine = cleanedComp.split(/\r?\n/).map((l) => l.trim()).find(Boolean) || '';
                if (firstLine) {
                    title = stripMarkdown(firstLine);
                    description = cleanedComp;
                }
            }
        }
    }

    const buttonLabels = [];
    const buttonCustomIds = [];
    for (const btn of walked.buttons) {
        if (typeof btn.label === 'string' && btn.label.trim()) {
            buttonLabels.push(btn.label.trim());
        }
        const cid = btn.customId || btn.custom_id || '';
        if (typeof cid === 'string' && cid.trim()) {
            buttonCustomIds.push(cid.trim());
        }
    }

    return {
        title,
        description,
        content,
        fullText: textParts.join('\n'),
        hasImage,
        hasThumbnail,
        hasSelectMenu: Boolean(walked.hasSelectMenu),
        imageUrls,
        buttonLabels,
        buttonCustomIds,
        hasFishAgainButton: Boolean(findFishAgainButtonId(message.components)),
    };
}

/**
 * URL gambar / media pertama pada sebuah pesan (embed, attachment, Components V2).
 * Dipakai untuk OCR CAPTCHA Virtual Fisher.
 */
function extractPrimaryImageUrl(message) {
    if (!message) return null;
    const info = extractMessageInfo(message);
    return info.imageUrls.length > 0 ? info.imageUrls[0] : null;
}

function isCaptchaMessage(info) {
    const rawLower = stripZeroWidth(info.fullText).toLowerCase();
    const plainLower = stripMarkdown(info.fullText).toLowerCase();
    const titleLower = stripMarkdown(info.title).toLowerCase();

    const hasActivePromptCue =
        plainLower.includes('anti-bot') ||
        plainLower.includes('antibot') ||
        plainLower.includes('anti bot') ||
        plainLower.includes('captcha') ||
        rawLower.includes('/verify') ||
        plainLower.includes('solve the') ||
        plainLower.includes('enter the code') ||
        plainLower.includes('type the code') ||
        plainLower.includes('please verify') ||
        plainLower.includes('you must verify');

    // Never treat the clean post-verification confirmation as a new CAPTCHA prompt
    if (plainLower.includes('you may now continue') && !hasActivePromptCue) {
        return false;
    }

    if (
        titleLower.includes('anti-bot') ||
        titleLower.includes('antibot') ||
        plainLower.includes('anti-bot') ||
        plainLower.includes('antibot') ||
        plainLower.includes('anti bot')
    ) {
        return true;
    }

    if (plainLower.includes('captcha')) return true;
    if (rawLower.includes('/verify') || plainLower.includes('/verify')) return true;

    const strongPhrases = [
        'are you a human',
        'are you human',
        'prove you are human',
        "prove you're human",
        'verify you are human',
        'verify that you are human',
        "verify that you're human",
        'human verification',
        'bot verification',
        'bot check',
        'type the code',
        'enter the code',
        'solve the code',
        'verification code',
        'code is unreadable',
        'verify regen',
        'you must verify',
        'please verify',
        'need to verify',
        'verify first',
        'verify before',
        'verification required',
        'complete verification',
        'complete the verification',
        'pending verification',
        'active verification',
        'cannot fish until',
        'cannot use commands until',
        'to continue, solve',
        'suspended from using',
        'currently suspended',
        'have been suspended',
        'have been banned',
        'you are banned',
        'blacklisted',
        'macro detected',
        'auto-fishing detected',
        'autofishing detected',
        'botting detected',
    ];

    for (const phrase of strongPhrases) {
        if (plainLower.includes(phrase)) return true;
    }

    if (
        plainLower.includes('verify') &&
        (
            plainLower.includes('human') ||
            plainLower.includes('code') ||
            plainLower.includes('bot') ||
            plainLower.includes('continue') ||
            plainLower.includes('above') ||
            plainLower.includes('below') ||
            plainLower.includes('answer') ||
            plainLower.includes('result') ||
            plainLower.includes('button') ||
            plainLower.includes('select') ||
            plainLower.includes('image') ||
            info.hasImage ||
            info.hasThumbnail
        )
    ) {
        return true;
    }

    if (
        plainLower.includes('human') &&
        (plainLower.includes('code') || plainLower.includes('check') || plainLower.includes('confirm') || info.hasImage)
    ) {
        return true;
    }

    // Button / component signals specific to verification/CAPTCHA challenges
    const btnPattern = /\b(verify|captcha|anti[_-]?bot|regen(?:erate)?)\b/i;
    if (Array.isArray(info.buttonLabels) && info.buttonLabels.some((lbl) => btnPattern.test(lbl))) {
        return true;
    }
    if (Array.isArray(info.buttonCustomIds) && info.buttonCustomIds.some((cid) => btnPattern.test(cid))) {
        return true;
    }

    return false;
}

function extractInteractionContext(message) {
    const inter = message && typeof message.interaction === 'object' ? message.interaction : null;
    const meta =
        (message && typeof message.interactionMetadata === 'object' && message.interactionMetadata) ||
        (message && typeof message.interaction_metadata === 'object' && message.interaction_metadata) ||
        null;
    const triggering =
        meta && typeof meta.triggering_interaction_metadata === 'object'
            ? meta.triggering_interaction_metadata
            : (meta && typeof meta.triggeringInteractionMetadata === 'object' ? meta.triggeringInteractionMetadata : null);

    const rawName =
        (inter && (inter.commandName || inter.name)) ||
        (meta && (meta.commandName || meta.name)) ||
        (triggering && (triggering.commandName || triggering.name)) ||
        '';
    const commandName = typeof rawName === 'string' ? rawName.trim().toLowerCase() : '';
    const baseCommand = commandName ? commandName.split(/\s+/)[0] : '';
    const type = (meta && meta.type !== undefined ? meta.type : null) ?? (inter && inter.type !== undefined ? inter.type : null);

    return {
        commandName,
        baseCommand,
        type,
        isComponent: type === 3 || type === 'MESSAGE_COMPONENT',
        isModalSubmit: type === 5 || type === 'MODAL_SUBMIT',
    };
}

function rememberManualInteractiveMessage(state, messageId) {
    if (!state || !messageId) return;
    if (!state.manualInteractiveMessageIds) {
        state.manualInteractiveMessageIds = new Set();
    }
    state.manualInteractiveMessageIds.add(String(messageId));
    if (state.manualInteractiveMessageIds.size > 30) {
        const oldest = state.manualInteractiveMessageIds.values().next().value;
        if (oldest !== undefined) state.manualInteractiveMessageIds.delete(oldest);
    }
}

function isUserInteractiveMessage(message, state) {
    if (!message || !state) return false;
    const msgId = message.id ? String(message.id) : '';
    if (msgId && state.manualInteractiveMessageIds && state.manualInteractiveMessageIds.has(msgId)) {
        return true;
    }

    const ctx = extractInteractionContext(message);
    if (ctx.baseCommand && ctx.baseCommand !== 'fish') {
        rememberManualInteractiveMessage(state, msgId);
        return true;
    }

    if ((ctx.isComponent || ctx.isModalSubmit) && msgId && msgId !== state.lastMessageId) {
        rememberManualInteractiveMessage(state, msgId);
        return true;
    }

    return false;
}

function isKnownNormalFisherResponse(info) {
    const plainLower = stripMarkdown(info.fullText).toLowerCase();
    const titleLower = stripMarkdown(info.title).toLowerCase();

    if (info.hasFishAgainButton) return true;
    if (info.hasSelectMenu) return true;
    if (titleLower.includes('you caught') || plainLower.includes('you caught')) return true;
    if (titleLower.includes('profile') || titleLower.includes('balance') || titleLower.includes('inventory')) return true;
    if (plainLower.includes('you must wait') || plainLower.includes('cooldown')) return true;
    if (plainLower.includes('boost ended') || plainLower.includes('boost has ended') || plainLower.includes('boost expired')) return true;
    if (
        plainLower.includes('sold ') ||
        plainLower.includes('you sold') ||
        plainLower.includes('bought ') ||
        plainLower.includes('you bought') ||
        plainLower.includes('daily reward') ||
        plainLower.includes('already claimed') ||
        plainLower.includes('next daily') ||
        plainLower.includes('not enough money') ||
        plainLower.includes('cannot afford') ||
        plainLower.includes('shop categories') ||
        plainLower.includes('bait shop') ||
        plainLower.includes('rod shop') ||
        plainLower.includes('biome shop') ||
        plainLower.includes('upgrade shop') ||
        plainLower.includes('boost shop') ||
        plainLower.includes('worker shop') ||
        plainLower.includes('charm shop') ||
        plainLower.includes('pet shop') ||
        plainLower.includes('boat shop') ||
        plainLower.includes('chest shop') ||
        plainLower.includes('clan shop') ||
        plainLower.includes('prestige shop') ||
        plainLower.includes('/shop ') ||
        plainLower.includes('your balance:') ||
        plainLower.includes('no bait selected') ||
        plainLower.includes('bait is consumed') ||
        plainLower.includes('selected bait') ||
        plainLower.includes('fishing rod') ||
        plainLower.includes('equipped') ||
        plainLower.includes('leaderboard') ||
        plainLower.includes('daily quest') ||
        plainLower.includes('quests') ||
        plainLower.includes('upgrades') ||
        plainLower.includes('biomes') ||
        plainLower.includes('charms') ||
        plainLower.includes('workers') ||
        plainLower.includes('clans') ||
        plainLower.includes('prestige') ||
        plainLower.includes('switched to') ||
        plainLower.includes('changed biome') ||
        plainLower.includes('biome changed') ||
        plainLower.includes('help menu') ||
        plainLower.includes('commands list')
    ) {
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

function createCaptchaState() {
    return {
        autoSolve: false,
        phase: 'idle', // idle | ocr | awaiting-code | awaiting-image | failed
        messageId: null,
        imageUrl: null,
        dedupeKey: null,
        codes: [],
        submitted: 0,
        regens: 0,
        tried: [],
        lastCode: '',
        lastError: null,
        startedAt: 0,
    };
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
                lastCatchKey: null,
                lastCaptchaMessageId: null,
                captcha: createCaptchaState(),
                nonCatchRepliesInRow: 0,
                lastUnknownReplyKey: null,
                manualInteractiveMessageIds: new Set(),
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
                    captchaWatchdog: null,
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
        if (state.timers.stagger && !keepStagger) {
            clearTimeout(state.timers.stagger);
            state.timers.stagger = null;
        }
        if (state.timers.captchaWatchdog) {
            clearTimeout(state.timers.captchaWatchdog);
            state.timers.captchaWatchdog = null;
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

    getLastMessageId(accNum) {
        const key = this._key(accNum);
        const state = this.states.get(key);
        return state ? state.lastMessageId : null;
    }

    _captchaApiKey(cfg) {
        const fromConfig = cfg && typeof cfg.ocrApiKey === 'string' ? cfg.ocrApiKey.trim() : '';
        if (fromConfig) return fromConfig;
        const fromEnv = process.env.OCR_SPACE_API_KEY || process.env.OCR_API_KEY || '';
        return String(fromEnv).trim();
    }

    _captchaAutoSolveEnabled(cfg) {
        return Boolean(cfg && cfg.captchaAutoSolve);
    }

    _captchaHasOcrKey(cfg) {
        return Boolean(cfg && cfg.captchaAutoSolve && this._captchaApiKey(cfg));
    }

    _resetCaptchaState(state) {
        if (state.timers && state.timers.captchaWatchdog) {
            clearTimeout(state.timers.captchaWatchdog);
            state.timers.captchaWatchdog = null;
        }
        state.captcha = createCaptchaState();
        state.lastCaptchaMessageId = null;
    }

    _armCaptchaWatchdog(state, delayMs, onTimeout) {
        if (state.timers.captchaWatchdog) {
            clearTimeout(state.timers.captchaWatchdog);
            state.timers.captchaWatchdog = null;
        }
        state.timers.captchaWatchdog = safeUnref(setTimeout(() => {
            state.timers.captchaWatchdog = null;
            try {
                onTimeout();
            } catch (err) {
                this._log(state, `[!] Captcha watchdog error: ${err?.message || err}`);
            }
        }, Math.max(1000, Math.round(delayMs || CAPTCHA_REPLY_TIMEOUT_MS))));
    }

    _clearCaptchaWatchdog(state) {
        if (state.timers.captchaWatchdog) {
            clearTimeout(state.timers.captchaWatchdog);
            state.timers.captchaWatchdog = null;
        }
    }

    _triggerCaptchaPause(state, accNum, reason = 'CAPTCHA terdeteksi!', messageId = null, { manual = true } = {}) {
        // Duplikat event yang sama tidak boleh menghentikan proses solve yang jalan.
        if (state.status === 'CAPTCHA_PAUSED' && messageId && state.lastCaptchaMessageId === messageId) {
            return;
        }

        this._clearTimers(state);
        if (state.status === 'RUNNING' || state.status === 'BREAK') {
            state.scheduler.onPauseStart(Date.now());
        }
        state.status = 'CAPTCHA_PAUSED';
        state.lastMessageRef = null;
        state.lastButtonCustomId = null;
        state.lastMessageId = null;
        state.nonCatchRepliesInRow = 0;
        state.lastUnknownReplyKey = null;

        if (messageId) {
            state.lastCaptchaMessageId = messageId;
        }

        this._log(
            state,
            manual
                ? `[!] ${reason} Fishing di-pause otomatis — silakan selesaikan manual di Discord lalu klik Resume.`
                : `[!] ${reason}`
        );
        console.error(
            manual
                ? `[Fisher][Akun ${accNum}] CAPTCHA detected (${reason})! Paused for manual verification.`
                : `[Fisher][Akun ${accNum}] CAPTCHA detected (${reason})! Attempting auto-solve.`
        );
    }

    /**
     * CAPTCHA terdeteksi. Urutan prioritas:
     *   1. Kode tertulis di teks pesan (format Virtual Fisher terbaru) -> langsung /verify.
     *   2. Gambar captcha -> OCR.
     *   3. Tidak ada keduanya -> pause manual.
     */
    async _handleCaptchaDetected(accNum, state, cfg, message, imageUrl, textCode = null) {
        const captcha = state.captcha;
        const dedupeKey = textCode ? `code:${textCode.toLowerCase()}` : (imageUrl ? `img:${imageUrl}` : null);

        // Pesan sama (MESSAGE_CREATE + MESSAGE_UPDATE / edit) tidak boleh memulai ulang.
        if (
            captcha.autoSolve &&
            dedupeKey &&
            captcha.dedupeKey === dedupeKey &&
            (captcha.phase === 'ocr' || captcha.phase === 'awaiting-code')
        ) {
            return;
        }

        if (!this._captchaAutoSolveEnabled(cfg)) {
            this._triggerCaptchaPause(state, accNum, 'CAPTCHA terdeteksi!', message.id || null);
            return;
        }

        // Tantangan baru (bukan lanjutan regen) -> reset hitungan regen & kode yang sudah dicoba.
        if (!captcha.autoSolve || captcha.phase === 'idle' || captcha.phase === 'failed') {
            captcha.regens = 0;
            captcha.tried = [];
        }

        // Pesan tanpa kode/gambar (mis. "solve the captcha posted above").
        if (!textCode && !imageUrl) {
            const inProgress =
                captcha.autoSolve &&
                (captcha.phase === 'ocr' ||
                    captcha.phase === 'awaiting-code' ||
                    captcha.phase === 'awaiting-image');

            if (inProgress) {
                // Sedang OCR / menunggu balasan / menunggu hasil regen: jangan restart.
                if (captcha.phase === 'awaiting-image') {
                    const found = await this._findRecentCaptchaCode(accNum, state, cfg);
                    if (found) {
                        this._log(state, `[*] Kode CAPTCHA baru ditemukan di riwayat: "${found.code}".`);
                        textCode = found.code;
                    }
                }
                if (!textCode) return;
            } else {
                // Captcha pertama tanpa payload: pause dulu (state aman), lalu cari di riwayat.
                this._triggerCaptchaPause(
                    state,
                    accNum,
                    'CAPTCHA terdeteksi, mencari kode di riwayat channel...',
                    message.id || null,
                    { manual: false }
                );
                const found = await this._findRecentCaptchaCode(accNum, state, cfg);
                if (found) {
                    this._log(state, `[*] Kode CAPTCHA ditemukan di riwayat channel: "${found.code}".`);
                    textCode = found.code;
                } else {
                    this._log(
                        state,
                        '[!] CAPTCHA terdeteksi tapi kode/gambar tidak ditemukan — verifikasi manual di Discord lalu klik Resume.'
                    );
                    return;
                }
            }
        }

        // Kode di teks bisa dikirim tanpa OCR; gambar butuh API key.
        if (!textCode && !this._captchaHasOcrKey(cfg)) {
            this._log(state, '[!] Auto-solve CAPTCHA butuh OCR API key untuk captcha bergambar (isi di Settings atau OCR_API_KEY).');
            this._triggerCaptchaPause(state, accNum, 'CAPTCHA terdeteksi!', message.id || null);
            return;
        }

        captcha.autoSolve = true;
        captcha.dedupeKey = dedupeKey || (textCode ? `code:${textCode.toLowerCase()}` : null);
        captcha.messageId = message.id || null;
        captcha.imageUrl = imageUrl || null;
        captcha.codes = [];
        captcha.submitted = 0;
        captcha.lastError = null;
        captcha.startedAt = Date.now();

        this._triggerCaptchaPause(
            state,
            accNum,
            'CAPTCHA terdeteksi, auto-solve berjalan...',
            message.id || null,
            { manual: false }
        );

        if (textCode) {
            captcha.phase = 'awaiting-code';
            this._log(state, `[*] Kode CAPTCHA terbaca dari teks: "${textCode}".`);
            void this._submitCaptchaCode(accNum, state, cfg, textCode);
            return;
        }

        captcha.phase = 'ocr';
        this._log(state, '[*] OCR CAPTCHA berjalan, fishing tetap di-pause sampai verifikasi selesai.');
        void this._solveCaptchaImage(accNum, state, cfg, imageUrl);
    }

    /**
     * Cari kode captcha terbaru di riwayat channel (untuk pesan pengingat tanpa kode,
     * atau setelah bot restart saat captcha masih menggantung).
     */
    async _findRecentCaptchaCode(accNum, state, cfg) {
        if (!state.client || !cfg.channelId) return null;

        let list = [];
        const channel = await this._resolveChannel(state.client, cfg.channelId);
        if (channel && channel.messages && typeof channel.messages.fetch === 'function') {
            try {
                const collection = await channel.messages.fetch({ limit: 30 });
                list = collection && typeof collection.values === 'function'
                    ? Array.from(collection.values())
                    : (Array.isArray(collection) ? collection : []);
            } catch {
                list = [];
            }
        }

        // LOW_MEMORY_MODE (MessageManager: 0) bisa menonaktifkan channel.messages.
        if (list.length === 0 && state.client.api?.channels) {
            try {
                const raw = await state.client.api.channels[cfg.channelId].messages.get({ query: { limit: 30 } });
                if (Array.isArray(raw)) list = raw;
            } catch {
                list = [];
            }
        }

        list.sort((a, b) => String(b.id).localeCompare(String(a.id)));

        const tried = new Set(
            state.captcha && Array.isArray(state.captcha.tried) ? state.captcha.tried : []
        );

        for (const msg of list) {
            if (!msg || msg.author?.id !== VIRTUAL_FISHER_ID) continue;
            const info = extractMessageInfo(msg);
            if (!isCaptchaMessage(info)) continue;
            const code = extractCaptchaCodeFromText(info.fullText);
            // Jangan ulangi kode yang sudah pernah dikirim (mis. captcha lama sebelum regen).
            if (code && !tried.has(code.toLowerCase())) return { code, messageId: msg.id };
        }
        return null;
    }

    async _submitCaptchaCode(accNum, state, cfg, code) {
        if (state.status !== 'CAPTCHA_PAUSED' || !state.captcha.autoSolve) return;

        const captcha = state.captcha;
        const latestCfg = cfg || this.loadConfig(accNum);
        const channel = state.client
            ? await this._resolveChannel(state.client, latestCfg.channelId)
            : null;
        if (!channel || typeof channel.sendSlash !== 'function') {
            this._failCaptchaAutoSolve(accNum, state, 'channel tidak tersedia untuk /verify');
            return;
        }
        if (state.status !== 'CAPTCHA_PAUSED' || !state.captcha.autoSolve) return;

        captcha.lastCode = code;
        captcha.submitted += 1;
        const triedKey = code.toLowerCase();
        if (!captcha.tried.includes(triedKey)) captcha.tried.push(triedKey);
        captcha.phase = 'awaiting-code';
        this._log(state, `[*] Mengirim /verify ${code} (percobaan ${captcha.submitted}).`);

        try {
            const res = await channel.sendSlash(VIRTUAL_FISHER_ID, 'verify', code);
            this._inspectInteractionResponse(accNum, state, res);
        } catch (err) {
            captcha.lastError = err?.message || String(err);
            this._log(state, `[!] Gagal mengirim /verify ${code}: ${captcha.lastError}`);
            this._clearCaptchaWatchdog(state);

            // discord.js-selfbot-v13 menolak promise sendSlash setelah ~5 dtk walau
            // balasan bot bisa datang belakangan. Jangan langsung regen; tunggu dulu.
            if (/INTERACTION_FAILED|timed?\s*out/i.test(captcha.lastError)) {
                this._armCaptchaWatchdog(state, CAPTCHA_REPLY_TIMEOUT_MS, () => {
                    if (state.status !== 'CAPTCHA_PAUSED' || !state.captcha.autoSolve) return;
                    if (state.captcha.phase !== 'awaiting-code' || state.captcha.lastCode !== code) return;
                    this._log(state, '[!] Balasan /verify tidak diterima, lanjut ke kandidat berikutnya.');
                    void this._afterCaptchaAttemptFails(accNum, state);
                });
                return;
            }

            await this._afterCaptchaAttemptFails(accNum, state, latestCfg);
            return;
        }

        if (state.status !== 'CAPTCHA_PAUSED' || !state.captcha.autoSolve) return;
        if (state.captcha.phase !== 'awaiting-code' || state.captcha.lastCode !== code) return;
        this._armCaptchaWatchdog(state, CAPTCHA_REPLY_TIMEOUT_MS, () => {
            if (state.status !== 'CAPTCHA_PAUSED' || !state.captcha.autoSolve) return;
            if (state.captcha.phase !== 'awaiting-code' || state.captcha.lastCode !== code) return;
            this._log(state, '[!] Tidak ada balasan /verify, lanjut ke kandidat berikutnya.');
            void this._afterCaptchaAttemptFails(accNum, state);
        });
    }

    async _afterCaptchaAttemptFails(accNum, state, cfg) {
        if (state.status !== 'CAPTCHA_PAUSED' || !state.captcha.autoSolve) return;
        if (state.captcha.codes.length > 0) {
            await this._submitNextCaptchaCode(accNum, state, cfg);
            return;
        }
        await this._requestCaptchaRegen(accNum, state, cfg);
    }

    async _solveCaptchaImage(accNum, state, cfg, imageUrl) {
        let result;
        try {
            result = await solveCaptchaImage({
                imageUrl,
                apiKey: this._captchaApiKey(cfg),
                log: (line) => this._log(state, line),
            });
        } catch (err) {
            result = { codes: [], source: 'error', error: err?.message || String(err) };
        }

        const captcha = state.captcha;
        // Proses sudah basi (stop/resume/captcha baru) -> buang hasil.
        if (state.status !== 'CAPTCHA_PAUSED' || !captcha.autoSolve || captcha.imageUrl !== imageUrl) {
            return;
        }

        if (!result || !Array.isArray(result.codes) || result.codes.length === 0) {
            captcha.lastError = (result && result.error) || 'no-code';
            this._log(state, `[!] OCR tidak menemukan kode yang valid (${captcha.lastError}).`);
            await this._requestCaptchaRegen(accNum, state, cfg);
            return;
        }

        captcha.codes = result.codes.slice(0, MAX_CAPTCHA_CODES);
        captcha.phase = 'awaiting-code';
        this._log(state, `[*] OCR menemukan kandidat: ${captcha.codes.join(', ')}.`);
        await this._submitNextCaptchaCode(accNum, state, cfg);
    }

    async _submitNextCaptchaCode(accNum, state, cfg) {
        if (state.status !== 'CAPTCHA_PAUSED' || !state.captcha.autoSolve) return;

        const captcha = state.captcha;
        const code = captcha.codes.shift();
        if (!code) {
            await this._requestCaptchaRegen(accNum, state, cfg);
            return;
        }
        await this._submitCaptchaCode(accNum, state, cfg, code);
    }

    async _requestCaptchaRegen(accNum, state, cfg) {
        if (state.status !== 'CAPTCHA_PAUSED' || !state.captcha.autoSolve) return;

        const captcha = state.captcha;
        if (captcha.regens >= MAX_CAPTCHA_REGENS) {
            this._failCaptchaAutoSolve(accNum, state, 'batas regen tercapai');
            return;
        }

        const latestCfg = cfg || this.loadConfig(accNum);
        if (!state.client) {
            this._failCaptchaAutoSolve(accNum, state, 'Discord client tidak tersedia');
            return;
        }
        const channel = await this._resolveChannel(state.client, latestCfg.channelId);
        if (!channel || typeof channel.sendSlash !== 'function') {
            this._failCaptchaAutoSolve(accNum, state, 'channel tidak tersedia untuk /verify regen');
            return;
        }
        if (state.status !== 'CAPTCHA_PAUSED' || !state.captcha.autoSolve) return;

        captcha.regens += 1;
        captcha.phase = 'awaiting-image';
        captcha.imageUrl = null;
        captcha.codes = [];
        captcha.lastCode = '';
        this._log(state, `[!] Meminta CAPTCHA baru: /verify regen (${captcha.regens}/${MAX_CAPTCHA_REGENS}).`);

        try {
            const res = await channel.sendSlash(VIRTUAL_FISHER_ID, 'verify', 'regen');
            this._inspectInteractionResponse(accNum, state, res);
        } catch (err) {
            const msg = err?.message || String(err);
            captcha.lastError = msg;
            this._log(state, `[!] Gagal mengirim /verify regen: ${msg}`);
            this._failCaptchaAutoSolve(accNum, state, msg);
            return;
        }

        if (state.status !== 'CAPTCHA_PAUSED' || !state.captcha.autoSolve) return;
        this._armCaptchaWatchdog(state, CAPTCHA_REPLY_TIMEOUT_MS, () => {
            if (state.status !== 'CAPTCHA_PAUSED' || !state.captcha.autoSolve) return;
            if (state.captcha.phase !== 'awaiting-image') return;
            this._failCaptchaAutoSolve(accNum, state, 'tidak ada CAPTCHA baru setelah regen');
        });
    }

    _failCaptchaAutoSolve(accNum, state, reason) {
        if (!state.captcha || state.captcha.phase === 'failed') return;
        this._clearCaptchaWatchdog(state);
        state.captcha.autoSolve = false;
        state.captcha.phase = 'failed';
        state.captcha.lastError = reason || 'unknown';
        state.lastCaptchaMessageId = null;
        this._log(
            state,
            `[!] Auto-solve CAPTCHA gagal (${reason}). Fishing tetap di-pause — verifikasi manual di Discord lalu klik Resume.`
        );
        console.error(
            `[Fisher][Akun ${accNum}] CAPTCHA auto-solve failed (${reason})! Paused for manual verification.`
        );
    }

    _finishCaptchaSolved(accNum, state) {
        const wasAuto = Boolean(state.captcha && state.captcha.autoSolve);
        this._clearTimers(state);
        this._resetCaptchaState(state);
        state.nonCatchRepliesInRow = 0;
        this._log(state, '[*] CAPTCHA terverifikasi, fishing siap dilanjutkan.');

        if (!wasAuto || state.status !== 'CAPTCHA_PAUSED') {
            return;
        }

        state.scheduler.onPauseEnd(Date.now());
        state.lastMessageRef = null;
        state.lastButtonCustomId = null;
        state.lastMessageId = null;
        if (!state.startedAt) state.startedAt = Date.now();
        state.status = 'RUNNING';
        this._log(state, '[*] Auto Fisher dilanjutkan otomatis setelah CAPTCHA terpecahkan.');
        this._scheduleLoop(accNum, randRange(1200, 2500));
    }

    _inspectInteractionResponse(accNum, state, res) {
        if (!res || typeof res !== 'object') return;

        // Detect Modal popup (e.g. anti-bot / verification modal) — never auto-submit
        const isModal =
            !res.author &&
            (res.constructor?.name === 'Modal' || typeof res.title === 'string');
        if (isModal) {
            this.handleModal(state.client, accNum, res);
            return;
        }

        // If Discord returned a Message (including ephemeral or updated reply), inspect it immediately
        const authorId = res.author?.id || null;
        if (authorId === VIRTUAL_FISHER_ID) {
            this.handleMessage(state.client, accNum, res);
        } else if (!authorId && (res.content || (Array.isArray(res.embeds) && res.embeds.length) || (Array.isArray(res.components) && res.components.length))) {
            // Some interaction responses may omit author; synthesize Virtual Fisher author + configured channel
            const cfg = this.loadConfig(accNum);
            this.handleMessage(state.client, accNum, {
                ...res,
                author: { id: VIRTUAL_FISHER_ID },
                channel: res.channel || { id: res.channelId || res.channel_id || cfg.channelId },
            });
        }
    }

    handleModal(client, accNum, modal) {
        if (!modal || typeof modal !== 'object') return;
        const state = this._getState(accNum);
        if (client && !state.client) state.client = client;

        // Only react if Fisher is actively running/breaking for this account
        if (state.status !== 'RUNNING' && state.status !== 'BREAK') return;

        const appId = modal.application?.id || modal.applicationId || modal.application_id || null;
        if (appId && appId !== VIRTUAL_FISHER_ID) return;

        const title = String(modal.title || '');
        const customId = String(modal.customId || modal.custom_id || '');
        const text = `${title} ${customId}`.toLowerCase();
        const hasText = Boolean(title.trim() || customId.trim());
        const looksLikeCaptcha =
            /\b(captcha|verify|verification|anti[_-]?bot|human|code)\b/i.test(text) ||
            (!hasText && appId === VIRTUAL_FISHER_ID);

        if (looksLikeCaptcha) {
            this._triggerCaptchaPause(
                state,
                accNum,
                `Modal verifikasi terdeteksi${title ? ` ("${title}")` : ''}!`,
                modal.id || customId || null
            );
        }
    }

    async _sendAuxCommand(accNum, state, cfg, channel, action) {
        const now = Date.now();
        const t = state.taskTimestamps;
        const boostFallbackMs = (cfg.boostsLength * 60 + 240) * 1000;
        let res = null;

        switch (action) {
            case 'sell':
                res = await channel.sendSlash(VIRTUAL_FISHER_ID, 'sell', 'all');
                if (cfg.autoSell) t.nextSellAt = now + randRange(8 * 60_000, 11 * 60_000);
                this._log(state, '[*] Mengirim /sell all.');
                break;

            case 'daily':
                res = await channel.sendSlash(VIRTUAL_FISHER_ID, 'daily');
                if (cfg.autoDaily) t.nextDailyAt = now + DAY_MS + randRange(60_000, 5 * 60_000);
                this._log(state, '[*] Mengirim /daily.');
                break;

            case 'profile':
                res = await channel.sendSlash(VIRTUAL_FISHER_ID, 'profile');
                if (cfg.autoUpdateInventory) t.nextProfileAt = now + randRange(10 * 60_000, 14 * 60_000);
                this._log(state, '[*] Mengirim /profile.');
                break;

            case 'more_fish': {
                const item = `fish${cfg.boostsLength}m`;
                res = await channel.sendSlash(VIRTUAL_FISHER_ID, 'buy', item);
                if (cfg.moreFish) t.nextMoreFishAt = now + boostFallbackMs + randRange(0, 60_000);
                this._log(state, `[*] Mengirim /buy ${item} (More Fish).`);
                break;
            }

            case 'more_treasures': {
                const item = `treasure${cfg.boostsLength}m`;
                res = await channel.sendSlash(VIRTUAL_FISHER_ID, 'buy', item);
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
                res = await channel.sendSlash(VIRTUAL_FISHER_ID, 'buy', arg);
                t.baitIntervalSec = Math.round(randRange(15 * 60, 30 * 60));
                t.nextBaitAt = now + t.baitIntervalSec * 1000;
                this._log(state, `[*] Mengirim /buy ${arg} (Auto Bait).`);
                break;
            }

            default:
                throw new Error(`Unknown action: ${action}`);
        }

        t.lastAuxActionAt = Date.now();
        this._inspectInteractionResponse(accNum, state, res);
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

    async _clickButtonSafe(message, customId) {
        // discord.js-selfbot-v13's Message#clickButton fires `this.client.api.interactions.post({ data })`
        // without awaiting or catching it, which leaks an Unhandled Promise Rejection whenever Discord
        // rejects a stale/disabled/Components-V2 button with 400/50035 Component validation failed.
        if (
            message &&
            message.client &&
            message.client.api &&
            message.client.api.interactions &&
            typeof message.client.api.interactions.post === 'function'
        ) {
            const resolved = typeof message.resolveComponent === 'function'
                ? message.resolveComponent(customId)
                : null;
            if (resolved && resolved.disabled) {
                throw new Error('BUTTON_CANNOT_CLICK');
            }

            let nonce = String(Date.now());
            let createPromiseInteraction = null;
            try {
                // eslint-disable-next-line global-require
                const djs = require('discord.js-selfbot-v13');
                if (djs && djs.SnowflakeUtil && typeof djs.SnowflakeUtil.generate === 'function') {
                    nonce = djs.SnowflakeUtil.generate();
                }
                if (djs && djs.Util && typeof djs.Util.createPromiseInteraction === 'function') {
                    createPromiseInteraction = djs.Util.createPromiseInteraction;
                }
            } catch {
                // Unit tests without full discord.js-selfbot-v13 runtime
            }

            const data = {
                type: 3,
                nonce,
                guild_id: message.guildId ?? message.guild?.id ?? null,
                channel_id: message.channelId ?? message.channel?.id ?? null,
                message_id: message.id,
                application_id: message.applicationId ?? message.author?.id ?? VIRTUAL_FISHER_ID,
                session_id: message.client.sessionId,
                message_flags: message.flags?.bitfield ?? 0,
                data: {
                    component_type: 2,
                    custom_id: (resolved && (resolved.customId ?? resolved.custom_id)) || customId,
                },
            };

            const waitPromise = createPromiseInteraction
                ? createPromiseInteraction(message.client, nonce, 5_000, true, message)
                : Promise.resolve(null);
            // Attach a secondary catch handler so if interactions.post rejects early,
            // waitPromise's 5s timeout rejection cannot surface as an unhandled rejection.
            waitPromise.catch(() => {});

            await message.client.api.interactions.post({ data });
            return await waitPromise;
        }

        return message.clickButton(customId);
    }

    async _sendFishAction(accNum, state, channel) {
        if (state.status !== 'RUNNING') return;

        if (
            state.lastMessageRef &&
            state.lastButtonCustomId &&
            typeof state.lastMessageRef.clickButton === 'function'
        ) {
            try {
                const res = await this._clickButtonSafe(state.lastMessageRef, state.lastButtonCustomId);
                this._inspectInteractionResponse(accNum, state, res);
                return;
            } catch {
                state.lastMessageRef = null;
                state.lastButtonCustomId = null;
                // Do NOT fall back to /fish if a CAPTCHA/pause arrived while clickButton failed
                if (state.status !== 'RUNNING') return;
            }
        }

        if (state.status !== 'RUNNING') return;
        const res = await channel.sendSlash(VIRTUAL_FISHER_ID, 'fish');
        this._inspectInteractionResponse(accNum, state, res);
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
                    await this._sendAuxCommand(accNum, state, cfg, channel, dueAux);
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

            await this._sendFishAction(accNum, state, channel);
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
        state.nonCatchRepliesInRow = 0;
        state.lastUnknownReplyKey = null;
        this._resetCaptchaState(state);
        state.lastMessageRef = null;
        state.lastButtonCustomId = null;
        state.lastMessageId = null;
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
        state.nonCatchRepliesInRow = 0;
        state.lastUnknownReplyKey = null;
        if (state.manualInteractiveMessageIds) state.manualInteractiveMessageIds.clear();
        this._resetCaptchaState(state);
        state.lastMessageRef = null;
        state.lastButtonCustomId = null;
        state.lastMessageId = null;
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
            state.lastMessageId = null;
            state.nonCatchRepliesInRow = 0;
            state.lastUnknownReplyKey = null;
            this._resetCaptchaState(state);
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
            await this._sendAuxCommand(accNum, state, cfg, channel, action);
            return { ok: true, action };
        } catch (err) {
            const msg = err?.message || String(err);
            this._log(state, `[!] Gagal menjalankan aksi ${action}: ${msg}`);
            return { ok: false, error: msg };
        }
    }

    handleMessage(client, accNum, message) {
        if (!message) return;

        const state = this._getState(accNum);
        if (client && !state.client) state.client = client;

        const authorId = message.author?.id || null;
        const isTrackedMessageUpdate = Boolean(
            !authorId && message.id && state.lastMessageId && message.id === state.lastMessageId
        );
        if (authorId !== VIRTUAL_FISHER_ID && !isTrackedMessageUpdate) return;

        const cfg = this.loadConfig(accNum);
        const msgChannelId = message.channel?.id || message.channelId || message.channel_id || '';
        const guildId = message.guildId || message.guild_id || message.guild?.id || null;
        const isDm =
            message.channel?.type === 'DM' ||
            message.channel?.type === 1 ||
            (!guildId && !message.guild && Boolean(msgChannelId) && msgChannelId !== cfg.channelId);

        const isConfiguredChannel = Boolean(cfg.channelId && msgChannelId === cfg.channelId);
        if (!isConfiguredChannel && !isDm) return;

        // Ignore DMs unless Fisher is currently active/paused for this account
        if (isDm && state.status !== 'RUNNING' && state.status !== 'BREAK' && state.status !== 'CAPTCHA_PAUSED') {
            return;
        }

        // If Discord attached interaction metadata, verify it belongs to this account
        const interactionUserId =
            message.interaction?.user?.id ||
            message.interactionMetadata?.user?.id ||
            message.interaction_metadata?.user?.id ||
            null;
        if (interactionUserId && client?.user?.id && interactionUserId !== client.user.id) {
            return;
        }

        const info = extractMessageInfo(message);
        const plainLower = stripMarkdown(info.fullText).toLowerCase();
        const titleLower = stripMarkdown(info.title).toLowerCase();

        // 1. Verification completed notice
        const verificationDone =
            plainLower.includes('you may now continue') ||
            plainLower.includes('verification complete') ||
            plainLower.includes('verification successful') ||
            plainLower.includes('verified successfully') ||
            plainLower.includes('captcha passed') ||
            plainLower.includes('passed the captcha');
        if (verificationDone) {
            if (state.captcha && state.captcha.autoSolve) {
                this._finishCaptchaSolved(accNum, state);
                return;
            }
            if (!isCaptchaMessage(info)) {
                this._resetCaptchaState(state);
                this._log(state, '[*] Verifikasi selesai terdeteksi — klik Resume untuk melanjutkan.');
                return;
            }
        }

        // 1b. Incorrect code while auto-solving -> coba kandidat berikutnya
        if (
            state.captcha &&
            state.captcha.autoSolve &&
            state.status === 'CAPTCHA_PAUSED' &&
            state.captcha.phase === 'awaiting-code' &&
            /(incorrect|wrong|invalid)\s+(code|answer)|code\s+(is|was)\s+(incorrect|wrong|invalid)/i.test(plainLower)
        ) {
            this._clearCaptchaWatchdog(state);
            this._log(state, `[!] Kode "${state.captcha.lastCode}" ditolak, mencoba kandidat berikutnya.`);
            void this._submitNextCaptchaCode(accNum, state, cfg);
            return;
        }

        // 2. CAPTCHA detection — pause immediately, auto-solve only if enabled
        if (isCaptchaMessage(info)) {
            this._handleCaptchaDetected(
                accNum,
                state,
                cfg,
                message,
                info.imageUrls[0] || null,
                extractCaptchaCodeFromText(info.fullText)
            ).catch((err) => {
                this._log(state, `[!] CAPTCHA handler error: ${err?.message || err}`);
            });
            return;
        }

        // Regenerated CAPTCHA arrived as an image-only message while waiting for the next prompt
        if (
            state.captcha &&
            state.captcha.autoSolve &&
            state.status === 'CAPTCHA_PAUSED' &&
            !state.captcha.imageUrl &&
            state.captcha.phase === 'awaiting-image' &&
            info.hasImage
        ) {
            this._handleCaptchaDetected(
                accNum,
                state,
                cfg,
                message,
                info.imageUrls[0] || null,
                extractCaptchaCodeFromText(info.fullText)
            ).catch((err) => {
                this._log(state, `[!] CAPTCHA handler error: ${err?.message || err}`);
            });
            return;
        }

        // DMs are only inspected for CAPTCHA / verification notices
        if (isDm) return;

        // 3. Fish catch response
        if (titleLower.includes('you caught') || plainLower.includes('you caught')) {
            state.nonCatchRepliesInRow = 0;

            const editedTs = message.editedTimestamp || (message.edited_timestamp ? Date.parse(message.edited_timestamp) : 0) || 0;
            const catchKey = message.id ? `${message.id}:${editedTs}` : null;
            const isDuplicateCatch = Boolean(catchKey && state.lastCatchKey === catchKey);

            if (!isDuplicateCatch) {
                if (catchKey) state.lastCatchKey = catchKey;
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
            }

            const fishAgainId = findFishAgainButtonId(message.components);
            if (fishAgainId) {
                state.lastMessageId = message.id || state.lastMessageId;
                state.lastButtonCustomId = fishAgainId;
                if (typeof message.clickButton === 'function') {
                    state.lastMessageRef = message;
                } else if (
                    state.lastMessageRef &&
                    state.lastMessageRef.id === message.id &&
                    typeof state.lastMessageRef._patch === 'function' &&
                    message._raw
                ) {
                    try {
                        state.lastMessageRef._patch(message._raw);
                    } catch {
                        state.lastMessageRef = null;
                    }
                } else if (!state.lastMessageRef || state.lastMessageRef.id !== message.id) {
                    state.lastMessageRef = null;
                }
            } else if (message.id && state.lastMessageId && message.id === state.lastMessageId) {
                state.lastMessageRef = null;
                state.lastButtonCustomId = null;
            }
            return;
        }

        // If our tracked Fish Again message was edited into something without Fish Again, drop the stale ref
        if (message.id && state.lastMessageId && message.id === state.lastMessageId && !info.hasFishAgainButton) {
            state.lastMessageRef = null;
            state.lastButtonCustomId = null;
        }

        // 4. Profile / Balance / Inventory response
        if (
            titleLower.includes('profile') ||
            titleLower.includes('balance') ||
            titleLower.includes('inventory of')
        ) {
            state.nonCatchRepliesInRow = 0;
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
            plainLower.includes('boost ended') ||
            plainLower.includes('boost has ended') ||
            plainLower.includes('boost expired')
        ) {
            state.nonCatchRepliesInRow = 0;
            if (cfg.moreFish && plainLower.includes('fish')) {
                state.taskTimestamps.nextMoreFishAt = Date.now() + randRange(2000, 8000);
                this._log(state, '[*] More Fish boost berakhir, menjadwalkan beli ulang...');
            }
            if (cfg.moreTreasures && plainLower.includes('treasure')) {
                state.taskTimestamps.nextMoreTreasuresAt = Date.now() + randRange(2000, 8000);
                this._log(state, '[*] More Treasures boost berakhir, menjadwalkan beli ulang...');
            }
            return;
        }

        // 6. Server cooldown warning -> add small backoff delay
        if (plainLower.includes('you must wait')) {
            state.nonCatchRepliesInRow = 0;
            const waitMatch = /wait\s+(\d+(?:\.\d+)?)\s*(?:s|sec|second)/i.exec(plainLower);
            const parsedMs = waitMatch ? Math.round(Number(waitMatch[1]) * 1000) : 0;
            const addMs = parsedMs > 0 ? parsedMs + randRange(400, 1000) : randRange(1500, 2500);
            state.extraBackoffMs = Math.min(15_000, (state.extraBackoffMs || 0) + addMs);
            this._log(state, `[*] Cooldown server terdeteksi, menambah jeda +${(addMs / 1000).toFixed(1)}s.`);
            return;
        }

        // 7. Safety net for unrecognized blocking / image responses while RUNNING
        if (state.status === 'RUNNING') {
            const recentlyRanAux = Date.now() - (state.taskTimestamps.lastAuxActionAt || 0) < 5000;
            const hasPayload = Boolean(plainLower || info.hasImage);
            if (!hasPayload || recentlyRanAux) {
                return;
            }

            // Ignore manual user interactions (e.g. /shop, /quests, /rod, clicking buttons/menus on other messages)
            if (isUserInteractiveMessage(message, state)) {
                return;
            }

            if (isKnownNormalFisherResponse(info)) {
                if (message.id && message.id !== state.lastMessageId) {
                    rememberManualInteractiveMessage(state, message.id);
                }
                return;
            }

            const editedTs = message.editedTimestamp || (message.edited_timestamp ? Date.parse(message.edited_timestamp) : 0) || 0;
            const unknownKey = message.id ? `${message.id}:${editedTs}:${plainLower.slice(0, 64)}` : null;
            if (unknownKey && state.lastUnknownReplyKey === unknownKey) {
                return;
            }
            if (unknownKey) {
                state.lastUnknownReplyKey = unknownKey;
            }

            state.nonCatchRepliesInRow = (state.nonCatchRepliesInRow || 0) + 1;
            const preview = plainLower.slice(0, 100) || (info.hasImage ? '[image-only message]' : '[empty]');
            this._log(state, `[?] Respon Virtual Fisher tidak dikenal (#${state.nonCatchRepliesInRow}): ${preview}`);

            // If Virtual Fisher keeps replying with unrecognized image/blocking messages (no Fish Again),
            // pause safely instead of repeatedly plowing into a new/unknown CAPTCHA format.
            if ((info.hasImage && !info.hasFishAgainButton && state.nonCatchRepliesInRow >= 2) || state.nonCatchRepliesInRow >= 4) {
                this._triggerCaptchaPause(
                    state,
                    accNum,
                    'Respon tak dikenal/indikasi CAPTCHA berulang dari Virtual Fisher!',
                    message.id || null
                );
            }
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
                captchaAutoSolve: Boolean(config.captchaAutoSolve),
                captchaSolving: Boolean(
                    state.status === 'CAPTCHA_PAUSED' &&
                    state.captcha.autoSolve &&
                    (
                        state.captcha.phase === 'ocr' ||
                        state.captcha.phase === 'awaiting-code' ||
                        state.captcha.phase === 'awaiting-image'
                    )
                ),
                captchaRegens: state.captcha.regens,
                captchaLastError: state.captcha.lastError,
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

function normalizeRawGatewayMessage(client, data) {
    if (!data || typeof data !== 'object') return null;
    const channelId = data.channel_id || '';
    const guildId = data.guild_id || null;
    const cachedChannel = channelId ? client?.channels?.cache?.get(channelId) : null;
    const channel = cachedChannel || {
        id: channelId,
        type: guildId ? 'GUILD_TEXT' : 'DM',
    };
    const mentionsArr = Array.isArray(data.mentions) ? data.mentions : [];

    return {
        id: data.id || null,
        author: data.author || null,
        channelId,
        channel_id: channelId,
        guildId,
        guild_id: guildId,
        channel,
        content: typeof data.content === 'string' ? data.content : '',
        embeds: Array.isArray(data.embeds) ? data.embeds : [],
        components: Array.isArray(data.components) ? data.components : [],
        attachments: Array.isArray(data.attachments) ? data.attachments : [],
        editedTimestamp: data.edited_timestamp ? Date.parse(data.edited_timestamp) : null,
        edited_timestamp: data.edited_timestamp || null,
        interaction: data.interaction || null,
        interactionMetadata: data.interaction_metadata || null,
        interaction_metadata: data.interaction_metadata || null,
        mentions: {
            users: {
                has: (id) => mentionsArr.some((u) => u && u.id === id),
            },
        },
        _raw: data,
    };
}

const manager = new FisherManager();

module.exports = {
    manager,
    FisherManager,
    VIRTUAL_FISHER_ID,
    DEFAULT_FISHER_CONFIG,
    MAX_CAPTCHA_REGENS,
    normalizeRawGatewayMessage,
    extractMessageInfo,
    extractPrimaryImageUrl,
    isCaptchaMessage,
};
