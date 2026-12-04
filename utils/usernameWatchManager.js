'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { getStore } = require('./jsonStore');
const { atomicWriteFile } = require('./atomicJson');
const realtimeHub = require('./realtimeHub');
const alertManager = require('./alertManager');

const DATA_DIR = path.join(__dirname, '..', 'data');
const STATE_FILE = path.join(DATA_DIR, 'username_watch.json');
const QUEUE_FILE = path.join(DATA_DIR, 'username_watch_queue.txt');

const POMELO_ATTEMPT_URL = 'https://discord.com/api/v9/users/@me/pomelo-attempt';
const REQUEST_TIMEOUT_MS = 8000;

const MIN_DELAY_MS = 1500;
const MAX_DELAY_MS = 60000;
const DEFAULT_DELAY_MS = 4000;

const MIN_COOLDOWN_EVERY = 0;
const MAX_COOLDOWN_EVERY = 5000;
const DEFAULT_COOLDOWN_EVERY = 50;

const MIN_COOLDOWN_MINUTES = 1;
const MAX_COOLDOWN_MINUTES = 120;
const DEFAULT_COOLDOWN_MINUTES = 5;

const MAX_QUEUE_SIZE = 50000;
const MAX_AVAILABLE_ENTRIES = 2000;
const MAX_RECENT_CHECKS = 40;
const QUEUE_PREVIEW_LIMIT = 20;
const MAX_CONSECUTIVE_ERRORS = 5;

const LETTERS = 'abcdefghijklmnopqrstuvwxyz';
const ALNUM = 'abcdefghijklmnopqrstuvwxyz0123456789';
const CONSONANTS = 'bcdfghjklmnpqrstvwxyz';
const VOWELS = 'aeiou';

const USERNAME_RE = /^[a-z0-9._]{2,32}$/;
const VALID_STATUSES = new Set([
    'idle',
    'running',
    'paused',
    'completed',
    'paused_captcha',
    'paused_error',
]);
const VALID_RESULTS = new Set([
    '',
    'available',
    'taken',
    'rate_limited',
    'captcha',
    'error',
]);
const VALID_CHARSETS = new Set(['letters', 'alnum', 'pronounceable']);

function createDefaultState() {
    return {
        delayMs: DEFAULT_DELAY_MS,
        cooldownEvery: DEFAULT_COOLDOWN_EVERY,
        cooldownMinutes: DEFAULT_COOLDOWN_MINUTES,
        notifyWebhook: true,
        cursor: 0,
        checkedCount: 0,
        takenCount: 0,
        errorCount: 0,
        rateLimitHits: 0,
        lastStatus: 'idle',
        lastMessage: '',
        lastCheckedName: '',
        lastCheckedResult: '',
        lastCheckedAt: 0,
        available: [],
        recentChecks: [],
    };
}

function clampDelayMs(value) {
    const parsed = Number.parseInt(String(value ?? DEFAULT_DELAY_MS), 10);
    if (!Number.isFinite(parsed)) return DEFAULT_DELAY_MS;
    return Math.min(MAX_DELAY_MS, Math.max(MIN_DELAY_MS, parsed));
}

function clampCooldownEvery(value) {
    const parsed = Number.parseInt(String(value ?? DEFAULT_COOLDOWN_EVERY), 10);
    if (!Number.isFinite(parsed)) return DEFAULT_COOLDOWN_EVERY;
    return Math.min(MAX_COOLDOWN_EVERY, Math.max(MIN_COOLDOWN_EVERY, parsed));
}

function clampCooldownMinutes(value) {
    const parsed = Number.parseInt(String(value ?? DEFAULT_COOLDOWN_MINUTES), 10);
    if (!Number.isFinite(parsed)) return DEFAULT_COOLDOWN_MINUTES;
    return Math.min(MAX_COOLDOWN_MINUTES, Math.max(MIN_COOLDOWN_MINUTES, parsed));
}

function clampInt(value, min, max, fallback) {
    const parsed = Number.parseInt(String(value ?? fallback), 10);
    if (!Number.isFinite(parsed)) return fallback;
    return Math.min(max, Math.max(min, parsed));
}

function nonNegInt(value) {
    const parsed = Number.parseInt(String(value ?? 0), 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
}

function isValidUsername(name) {
    return typeof name === 'string' && USERNAME_RE.test(name) && !name.includes('..');
}

function normalizeAvailableEntry(entry) {
    if (!entry || typeof entry !== 'object') return null;
    const username = String(entry.username || '').trim().toLowerCase();
    if (!isValidUsername(username)) return null;
    const foundAt = Number.isFinite(Number(entry.foundAt)) && Number(entry.foundAt) > 0
        ? Number(entry.foundAt)
        : Date.now();
    const acc = Number(entry.accountIndex);
    const accountIndex = Number.isInteger(acc) && acc > 0 ? acc : null;
    return { username, foundAt, accountIndex };
}

function normalizeRecentCheck(entry) {
    if (!entry || typeof entry !== 'object') return null;
    const username = String(entry.username || '').trim().toLowerCase();
    if (!username) return null;
    const result = VALID_RESULTS.has(entry.result) ? entry.result : 'error';
    const at = Number.isFinite(Number(entry.at)) && Number(entry.at) > 0
        ? Number(entry.at)
        : Date.now();
    return { username, result, at };
}

const store = getStore(STATE_FILE, {
    defaultValue: createDefaultState,
    indent: 2,
    debounceMs: 1000,
    normalize(raw) {
        const defaults = createDefaultState();
        if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return defaults;

        const seenAvailable = new Set();
        const available = [];
        if (Array.isArray(raw.available)) {
            for (const item of raw.available) {
                const norm = normalizeAvailableEntry(item);
                if (!norm || seenAvailable.has(norm.username)) continue;
                seenAvailable.add(norm.username);
                available.push(norm);
                if (available.length >= MAX_AVAILABLE_ENTRIES) break;
            }
        }

        const recentChecks = Array.isArray(raw.recentChecks)
            ? raw.recentChecks.map(normalizeRecentCheck).filter(Boolean).slice(0, MAX_RECENT_CHECKS)
            : [];

        const rawStatus = typeof raw.lastStatus === 'string' && VALID_STATUSES.has(raw.lastStatus)
            ? raw.lastStatus
            : 'idle';
        const rawResult = typeof raw.lastCheckedResult === 'string' && VALID_RESULTS.has(raw.lastCheckedResult)
            ? raw.lastCheckedResult
            : '';

        return {
            delayMs: clampDelayMs(raw.delayMs),
            cooldownEvery: clampCooldownEvery(raw.cooldownEvery),
            cooldownMinutes: clampCooldownMinutes(raw.cooldownMinutes),
            notifyWebhook: raw.notifyWebhook !== undefined ? Boolean(raw.notifyWebhook) : true,
            cursor: nonNegInt(raw.cursor),
            checkedCount: nonNegInt(raw.checkedCount),
            takenCount: nonNegInt(raw.takenCount),
            errorCount: nonNegInt(raw.errorCount),
            rateLimitHits: nonNegInt(raw.rateLimitHits),
            lastStatus: rawStatus,
            lastMessage: typeof raw.lastMessage === 'string' ? raw.lastMessage.slice(0, 300) : '',
            lastCheckedName: typeof raw.lastCheckedName === 'string' ? raw.lastCheckedName.slice(0, 64) : '',
            lastCheckedResult: rawResult,
            lastCheckedAt: nonNegInt(raw.lastCheckedAt),
            available,
            recentChecks,
        };
    },
});

// Runtime-only state (never auto-resumes across process restarts)
let running = false;
let rateLimitUntil = 0;
let cooldownUntil = 0;
let checksSinceCooldown = 0;
let activeAccountIndex = null;
let clientProvider = null;
let loopTimer = null;
let loopToken = 0;
let consecutiveErrors = 0;

// Lazily loaded queue cache
let queue = null;
let queueSet = null;

function ensureQueueLoaded() {
    if (queue !== null && queueSet !== null) return queue;
    const loaded = [];
    const seen = new Set();
    try {
        if (fs.existsSync(QUEUE_FILE)) {
            const raw = fs.readFileSync(QUEUE_FILE, 'utf8');
            const lines = raw.split(/\r?\n/);
            for (const line of lines) {
                const name = line.trim().toLowerCase();
                if (!name || !isValidUsername(name) || seen.has(name)) continue;
                seen.add(name);
                loaded.push(name);
                if (loaded.length >= MAX_QUEUE_SIZE) break;
            }
        }
    } catch (err) {
        console.error('[usernameWatchManager] Failed to load queue file:', err?.message || err);
    }
    queue = loaded;
    queueSet = seen;
    return queue;
}

function saveQueueToDisk() {
    ensureQueueLoaded();
    const content = queue.length > 0 ? `${queue.join('\n')}\n` : '';
    atomicWriteFile(QUEUE_FILE, content);
}

function clearLoopTimer() {
    if (loopTimer) {
        clearTimeout(loopTimer);
        loopTimer = null;
    }
}

function createHttpError(message, status = 400) {
    const err = new Error(message);
    err.status = status;
    return err;
}

function encodeBase(num, alphabet, length) {
    const base = alphabet.length;
    let out = '';
    let n = num;
    for (let i = 0; i < length; i += 1) {
        out = alphabet[n % base] + out;
        n = Math.floor(n / base);
    }
    return out;
}

function patternSpace(pattern) {
    let total = 1;
    for (let i = 0; i < pattern.length; i += 1) {
        total *= pattern[i] === 'V' ? VOWELS.length : CONSONANTS.length;
    }
    return total;
}

function encodePattern(num, pattern) {
    let out = '';
    let n = num;
    for (let i = pattern.length - 1; i >= 0; i -= 1) {
        const pool = pattern[i] === 'V' ? VOWELS : CONSONANTS;
        const base = pool.length;
        out = pool[n % base] + out;
        n = Math.floor(n / base);
    }
    return out;
}

function makeAlternatingPattern(length, startWithVowel) {
    let out = '';
    for (let i = 0; i < length; i += 1) {
        const isVowel = startWithVowel ? (i % 2 === 0) : (i % 2 === 1);
        out += isVowel ? 'V' : 'C';
    }
    return out;
}

function buildPronounceableTiers(length) {
    const altC = makeAlternatingPattern(length, false);
    const altV = makeAlternatingPattern(length, true);
    const tier1 = [altC, altV];
    const used = new Set(tier1);

    const secondaryCandidates = [
        // CVCC... / ending consonant cluster
        length >= 4 ? `CVCC${altC.slice(4)}` : 'CVV',
        // CCVC... / leading consonant cluster
        length >= 4 ? `CCVC${altV.slice(4)}` : 'CCV',
        // VCCV... / internal consonant pair
        length >= 4 ? `VCCV${altC.slice(4)}` : 'VCC',
        // CVVC... / internal vowel pair
        length >= 4 ? `CVVC${altV.slice(4)}` : 'VVC',
        // Additional pronounceable variants for longer names
        length >= 5 ? `${altC.slice(0, length - 2)}CC` : '',
        length >= 5 ? `C${altC.slice(0, length - 1)}` : '',
    ].filter((p) => p.length === length && !used.has(p));

    const tier2 = [];
    for (const pat of secondaryCandidates) {
        if (!used.has(pat)) {
            used.add(pat);
            tier2.push(pat);
        }
    }

    return [tier1, tier2].filter((tier) => tier.length > 0);
}

function sampleFromPatternTier(patterns, targetAdd, existingSet, output, attemptsState) {
    const entries = patterns.map((pattern) => ({ pattern, space: patternSpace(pattern) }));
    let totalSpace = 0;
    for (const entry of entries) {
        totalSpace += entry.space;
    }
    if (totalSpace <= 0) return 0;

    // Stop random sampling of a single tier before coupon-collector saturation slows it down.
    const tierCap = Math.min(targetAdd, Math.max(1, Math.floor(totalSpace * 0.8)));
    let added = 0;
    let consecutiveMisses = 0;
    const maxConsecutiveMisses = 64;

    while (
        added < tierCap &&
        attemptsState.used < attemptsState.max &&
        consecutiveMisses < maxConsecutiveMisses
    ) {
        attemptsState.used += 1;
        let pick = crypto.randomInt(0, totalSpace);
        let chosen = entries[0].pattern;
        for (const entry of entries) {
            if (pick < entry.space) {
                chosen = entry.pattern;
                break;
            }
            pick -= entry.space;
        }
        const candidate = encodePattern(pick, chosen);
        if (existingSet.has(candidate)) {
            consecutiveMisses += 1;
            continue;
        }
        consecutiveMisses = 0;
        existingSet.add(candidate);
        output.push(candidate);
        added += 1;
    }

    return added;
}

function sampleFromAlphabet(alphabet, length, targetAdd, existingSet, output, attemptsState) {
    const totalSpace = Math.pow(alphabet.length, length);
    let added = 0;
    let consecutiveMisses = 0;
    const maxConsecutiveMisses = 400;

    while (
        added < targetAdd &&
        attemptsState.used < attemptsState.max &&
        consecutiveMisses < maxConsecutiveMisses
    ) {
        attemptsState.used += 1;
        const idx = crypto.randomInt(0, totalSpace);
        const candidate = encodeBase(idx, alphabet, length);
        if (existingSet.has(candidate)) {
            consecutiveMisses += 1;
            continue;
        }
        consecutiveMisses = 0;
        existingSet.add(candidate);
        output.push(candidate);
        added += 1;
    }

    return added;
}

function computeEtaSeconds(remaining, state, now) {
    if (remaining <= 0) return 0;
    const activeCooldownMs = cooldownUntil > now ? (cooldownUntil - now) : 0;
    const activeRateLimitMs = rateLimitUntil > now ? (rateLimitUntil - now) : 0;
    let totalMs = remaining * state.delayMs + activeCooldownMs + activeRateLimitMs;

    if (state.cooldownEvery > 0 && remaining > 1) {
        const effectiveSince = activeCooldownMs > 0
            ? 0
            : Math.min(checksSinceCooldown, Math.max(0, state.cooldownEvery - 1));
        const futureCooldowns = Math.floor((remaining - 1 + effectiveSince) / state.cooldownEvery);
        totalMs += futureCooldowns * state.cooldownMinutes * 60_000;
    }

    return Math.ceil(totalMs / 1000);
}

function getSnapshot() {
    ensureQueueLoaded();
    const state = store.get();
    const totalQueued = queue.length;
    const cursor = Math.min(state.cursor, totalQueued);
    const remaining = Math.max(0, totalQueued - cursor);
    const available = Array.isArray(state.available) ? state.available : [];
    const recentChecks = Array.isArray(state.recentChecks) ? state.recentChecks : [];
    const now = Date.now();
    const effectiveStatus = running
        ? 'running'
        : (state.lastStatus === 'running' ? 'paused' : state.lastStatus);

    return {
        running,
        delayMs: state.delayMs,
        cooldownEvery: state.cooldownEvery,
        cooldownMinutes: state.cooldownMinutes,
        cooldownUntil: running && cooldownUntil > now ? cooldownUntil : 0,
        checksSinceCooldown,
        notifyWebhook: state.notifyWebhook,
        cursor,
        totalQueued,
        remaining,
        checkedCount: state.checkedCount,
        takenCount: state.takenCount,
        availableCount: available.length,
        errorCount: state.errorCount,
        rateLimitHits: state.rateLimitHits,
        lastStatus: effectiveStatus,
        lastMessage: state.lastMessage,
        lastCheckedName: state.lastCheckedName,
        lastCheckedResult: state.lastCheckedResult,
        lastCheckedAt: state.lastCheckedAt,
        rateLimitUntil: rateLimitUntil > now ? rateLimitUntil : 0,
        etaSeconds: computeEtaSeconds(remaining, state, now),
        queuePreview: queue.slice(cursor, cursor + QUEUE_PREVIEW_LIMIT),
        available,
        recentChecks,
    };
}

function publishSnapshot() {
    const snapshot = getSnapshot();
    realtimeHub.publish('username-watch', snapshot);
    return snapshot;
}

function prependRecentCheck(draft, username, result, at) {
    if (!Array.isArray(draft.recentChecks)) draft.recentChecks = [];
    draft.recentChecks.unshift({ username, result, at });
    if (draft.recentChecks.length > MAX_RECENT_CHECKS) {
        draft.recentChecks.splice(MAX_RECENT_CHECKS);
    }
}

function prependAvailable(draft, username, foundAt, accountIndex) {
    if (!Array.isArray(draft.available)) draft.available = [];
    const filtered = draft.available.filter((item) => item && item.username !== username);
    filtered.unshift({
        username,
        foundAt,
        accountIndex: Number.isInteger(Number(accountIndex)) && Number(accountIndex) > 0
            ? Number(accountIndex)
            : null,
    });
    if (filtered.length > MAX_AVAILABLE_ENTRIES) {
        filtered.splice(MAX_AVAILABLE_ENTRIES);
    }
    draft.available = filtered;
}

function notifyAvailableWebhook(username, client, accountIndex) {
    const state = store.peek();
    if (!state.notifyWebhook) return;
    const accNum = Number.isInteger(Number(accountIndex)) && Number(accountIndex) > 0
        ? Number(accountIndex)
        : null;
    const accountLabel = client?.user?.username || (accNum ? `Account #${accNum}` : 'System');
    void alertManager.recordAndNotify({
        level: 'info',
        kind: 'username_available',
        accountIndex: accNum,
        username: accountLabel,
        title: 'Available Discord Username Found',
        detail: `Username \`${username}\` is currently available!`,
        bypassCooldown: true,
    });
}

function stop(reason = '') {
    loopToken += 1;
    clearLoopTimer();
    const wasRunning = running;
    running = false;
    rateLimitUntil = 0;
    cooldownUntil = 0;
    checksSinceCooldown = 0;
    consecutiveErrors = 0;

    if (wasRunning) {
        store.update((draft) => {
            draft.lastStatus = 'paused';
            draft.lastMessage = reason || 'Watcher paused.';
        });
        store.flush();
        return publishSnapshot();
    }

    return getSnapshot();
}

function generateBatch({
    count = MAX_QUEUE_SIZE,
    length = 4,
    charset = 'letters',
    mode = 'replace',
} = {}) {
    ensureQueueLoaded();

    const safeCount = clampInt(count, 1, MAX_QUEUE_SIZE, MAX_QUEUE_SIZE);
    const safeLength = clampInt(length, 3, 8, 4);
    const safeCharset = VALID_CHARSETS.has(charset) ? charset : 'letters';
    const safeMode = mode === 'append' ? 'append' : 'replace';

    if (safeMode === 'replace' && running) {
        stop('Stopped to replace username queue.');
    }

    const baseQueue = safeMode === 'append' ? queue : [];
    const workingSet = safeMode === 'append' ? new Set(queueSet) : new Set();
    const capacityLeft = Math.max(0, MAX_QUEUE_SIZE - baseQueue.length);
    const targetToGenerate = Math.min(safeCount, capacityLeft);

    const generatedList = [];
    if (targetToGenerate > 0) {
        const attemptsState = { used: 0, max: safeCount * 12 };

        if (safeCharset === 'letters') {
            sampleFromAlphabet(LETTERS, safeLength, targetToGenerate, workingSet, generatedList, attemptsState);
        } else if (safeCharset === 'alnum') {
            sampleFromAlphabet(ALNUM, safeLength, targetToGenerate, workingSet, generatedList, attemptsState);
        } else {
            const tiers = buildPronounceableTiers(safeLength);
            let remaining = targetToGenerate;
            for (const tier of tiers) {
                if (remaining <= 0 || attemptsState.used >= attemptsState.max) break;
                const added = sampleFromPatternTier(tier, remaining, workingSet, generatedList, attemptsState);
                remaining -= added;
            }
            if (remaining > 0 && attemptsState.used < attemptsState.max) {
                sampleFromAlphabet(LETTERS, safeLength, remaining, workingSet, generatedList, attemptsState);
            }
        }
    }

    if (safeMode === 'replace') {
        cooldownUntil = 0;
        checksSinceCooldown = 0;
        queue = generatedList;
        queueSet = workingSet;
        saveQueueToDisk();
        store.update((draft) => {
            draft.cursor = 0;
            draft.checkedCount = 0;
            draft.takenCount = 0;
            draft.errorCount = 0;
            draft.rateLimitHits = 0;
            draft.recentChecks = [];
            draft.lastCheckedName = '';
            draft.lastCheckedResult = '';
            draft.lastCheckedAt = 0;
            draft.lastStatus = 'idle';
            draft.lastMessage = `Generated ${generatedList.length.toLocaleString()} ${safeLength}-char ${safeCharset} usernames.`;
        });
        store.flush();
    } else if (generatedList.length > 0) {
        for (const item of generatedList) {
            queue.push(item);
            queueSet.add(item);
        }
        saveQueueToDisk();
        store.update((draft) => {
            if (draft.lastStatus === 'completed') {
                draft.lastStatus = running ? 'running' : 'idle';
            }
            draft.lastMessage = `Appended ${generatedList.length.toLocaleString()} ${safeLength}-char ${safeCharset} usernames.`;
        });
        store.flush();
    }

    const snapshot = publishSnapshot();
    return {
        generated: generatedList.length,
        totalQueued: queue.length,
        snapshot,
    };
}

function addManualNames(rawText) {
    ensureQueueLoaded();

    const text = Array.isArray(rawText) ? rawText.join('\n') : String(rawText ?? '');
    const tokens = text
        .split(/[\s,;]+/)
        .map((t) => t.trim().toLowerCase())
        .filter(Boolean);

    let added = 0;
    let invalid = 0;

    for (const token of tokens) {
        if (!isValidUsername(token)) {
            invalid += 1;
            continue;
        }
        if (queueSet.has(token)) continue;
        if (queue.length >= MAX_QUEUE_SIZE) break;
        queueSet.add(token);
        queue.push(token);
        added += 1;
    }

    if (added > 0) {
        saveQueueToDisk();
        store.update((draft) => {
            if (draft.lastStatus === 'completed') {
                draft.lastStatus = running ? 'running' : 'idle';
            }
            draft.lastMessage = `Added ${added.toLocaleString()} username(s) to queue.`;
        });
        store.flush();
    }

    const snapshot = publishSnapshot();
    return {
        added,
        invalid,
        totalQueued: queue.length,
        snapshot,
    };
}

function updateConfig({ delayMs, notifyWebhook, cooldownEvery, cooldownMinutes } = {}) {
    store.update((draft) => {
        if (delayMs !== undefined) {
            draft.delayMs = clampDelayMs(delayMs);
        }
        if (notifyWebhook !== undefined) {
            draft.notifyWebhook = Boolean(notifyWebhook);
        }
        if (cooldownEvery !== undefined) {
            draft.cooldownEvery = clampCooldownEvery(cooldownEvery);
        }
        if (cooldownMinutes !== undefined) {
            draft.cooldownMinutes = clampCooldownMinutes(cooldownMinutes);
        }
    });
    store.flush();
    return publishSnapshot();
}

async function checkUsernameOnce(username, token) {
    const cleanName = String(username || '').trim().toLowerCase();
    if (!isValidUsername(cleanName)) {
        return { outcome: 'error', message: 'Invalid Discord username format.' };
    }
    const cleanToken = typeof token === 'string' ? token.trim() : '';
    if (!cleanToken) {
        return { outcome: 'auth_error', message: 'Active Discord account token is unavailable.' };
    }

    let res;
    try {
        res = await fetch(POMELO_ATTEMPT_URL, {
            method: 'POST',
            headers: {
                Authorization: cleanToken,
                'Content-Type': 'application/json',
                'User-Agent': 'Mozilla/5.0',
            },
            body: JSON.stringify({ username: cleanName }),
            signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
    } catch (err) {
        const msg = err?.name === 'TimeoutError'
            ? 'Discord availability request timed out.'
            : (err?.message || 'Network request failed.');
        return { outcome: 'error', message: msg };
    }

    let body = null;
    try {
        const raw = await res.text();
        if (raw) body = JSON.parse(raw);
    } catch {
        body = null;
    }

    if (body && (body.captcha_key || body.captcha_sitekey)) {
        return { outcome: 'captcha', message: 'Discord requested a CAPTCHA challenge.' };
    }

    if (res.status === 429) {
        const bodyRetry = Number(body?.retry_after);
        const headerRetry = Number(res.headers.get('retry-after'));
        const retrySec = Number.isFinite(bodyRetry) && bodyRetry > 0
            ? bodyRetry
            : (Number.isFinite(headerRetry) && headerRetry > 0 ? headerRetry : 5);
        const retryAfterMs = Math.max(MIN_DELAY_MS, Math.ceil(retrySec * 1000) + 500);
        return {
            outcome: 'rate_limited',
            retryAfterMs,
            message: `Rate limited by Discord. Backing off ${Math.ceil(retryAfterMs / 1000)}s.`,
        };
    }

    if (res.status === 401 || res.status === 403) {
        return { outcome: 'auth_error', message: `Discord rejected check (HTTP ${res.status}).` };
    }

    if (res.ok && typeof body?.taken === 'boolean') {
        return {
            outcome: body.taken ? 'taken' : 'available',
            message: body.taken ? 'Username is taken.' : 'Username is available!',
        };
    }

    return {
        outcome: 'error',
        message: typeof body?.message === 'string' && body.message ? body.message : `HTTP ${res.status}`,
    };
}

async function checkOneNow(rawUsername, client, accountIndex) {
    const username = String(rawUsername || '').trim().toLowerCase();
    if (!isValidUsername(username)) {
        throw createHttpError('Invalid username. Use 2-32 chars: a-z, 0-9, "_", "." (no "..").', 400);
    }
    if (!client || !client.token) {
        throw createHttpError('Active Discord client is not ready or token is unavailable.', 503);
    }

    const result = await checkUsernameOnce(username, client.token);
    const now = Date.now();
    const recordedResult = result.outcome === 'auth_error' ? 'error' : result.outcome;

    if (result.outcome === 'rate_limited') {
        rateLimitUntil = now + Math.max(MIN_DELAY_MS, result.retryAfterMs || DEFAULT_DELAY_MS);
    }

    store.update((draft) => {
        draft.lastCheckedName = username;
        draft.lastCheckedResult = recordedResult;
        draft.lastCheckedAt = now;
        if (result.outcome === 'rate_limited') {
            draft.rateLimitHits += 1;
        }
        if (result.outcome === 'available') {
            prependAvailable(draft, username, now, accountIndex);
        }
        prependRecentCheck(draft, username, recordedResult, now);
    });

    if (result.outcome === 'available') {
        store.flush();
        notifyAvailableWebhook(username, client, accountIndex);
    }

    const snapshot = publishSnapshot();
    return {
        outcome: result.outcome,
        username,
        message: result.message || '',
        snapshot,
    };
}

function scheduleNextTick(delayMs, token) {
    clearLoopTimer();
    if (!running || token !== loopToken) return;
    const waitMs = Math.max(0, Number(delayMs) || 0);
    loopTimer = setTimeout(() => {
        loopTimer = null;
        void runTick(token);
    }, waitMs);
    if (typeof loopTimer.unref === 'function') loopTimer.unref();
}

function scheduleCooldownRest(state, token) {
    const restMs = state.cooldownMinutes * 60_000;
    cooldownUntil = Date.now() + restMs;
    store.update((draft) => {
        draft.lastMessage = `Auto-cooldown: resting ${state.cooldownMinutes} min after ${state.cooldownEvery} checks.`;
    });
    publishSnapshot();

    clearLoopTimer();
    if (!running || token !== loopToken) return;

    loopTimer = setTimeout(() => {
        loopTimer = null;
        if (!running || token !== loopToken) return;
        cooldownUntil = 0;
        checksSinceCooldown = 0;
        store.update((draft) => {
            draft.lastMessage = 'Scanning username queue...';
        });
        publishSnapshot();
        void runTick(token);
    }, restMs);
    if (typeof loopTimer.unref === 'function') loopTimer.unref();
}

function scheduleAfterCompletedCheck(nextState, token) {
    checksSinceCooldown += 1;
    if (nextState.cursor >= queue.length) {
        completeQueueScan();
        return;
    }
    if (nextState.cooldownEvery > 0 && checksSinceCooldown >= nextState.cooldownEvery) {
        scheduleCooldownRest(nextState, token);
        return;
    }
    publishSnapshot();
    scheduleNextTick(nextState.delayMs, token);
}

function completeQueueScan() {
    running = false;
    rateLimitUntil = 0;
    cooldownUntil = 0;
    checksSinceCooldown = 0;
    consecutiveErrors = 0;
    clearLoopTimer();
    store.update((draft) => {
        draft.lastStatus = 'completed';
        draft.lastMessage = 'Completed scanning queue.';
    });
    store.flush();
    publishSnapshot();
}

async function runTick(token) {
    if (!running || token !== loopToken) return;

    ensureQueueLoaded();
    const currentState = store.peek();
    if (currentState.cursor >= queue.length) {
        completeQueueScan();
        return;
    }

    let client = null;
    try {
        client = typeof clientProvider === 'function' ? clientProvider() : null;
    } catch {
        client = null;
    }

    if (!client || !client.token) {
        running = false;
        rateLimitUntil = 0;
        cooldownUntil = 0;
        checksSinceCooldown = 0;
        clearLoopTimer();
        store.update((draft) => {
            draft.lastStatus = 'paused_error';
            draft.lastMessage = 'Active Discord client is offline or token unavailable.';
        });
        store.flush();
        publishSnapshot();
        return;
    }

    const username = queue[currentState.cursor];
    const result = await checkUsernameOnce(username, client.token);

    if (!running || token !== loopToken) return;

    const now = Date.now();

    if (result.outcome === 'rate_limited') {
        const retryAfterMs = Math.max(MIN_DELAY_MS, result.retryAfterMs || 5000);
        rateLimitUntil = now + retryAfterMs;
        consecutiveErrors = 0;
        store.update((draft) => {
            draft.rateLimitHits += 1;
            draft.lastCheckedName = username;
            draft.lastCheckedResult = 'rate_limited';
            draft.lastCheckedAt = now;
            draft.lastMessage = result.message || `Rate limited. Retrying in ${Math.ceil(retryAfterMs / 1000)}s.`;
            prependRecentCheck(draft, username, 'rate_limited', now);
        });
        publishSnapshot();
        scheduleNextTick(retryAfterMs, token);
        return;
    }

    if (result.outcome === 'captcha') {
        running = false;
        rateLimitUntil = 0;
        cooldownUntil = 0;
        checksSinceCooldown = 0;
        consecutiveErrors = 0;
        clearLoopTimer();
        store.update((draft) => {
            draft.lastStatus = 'paused_captcha';
            draft.lastMessage = result.message || 'Discord requested a CAPTCHA challenge.';
            draft.lastCheckedName = username;
            draft.lastCheckedResult = 'captcha';
            draft.lastCheckedAt = now;
            prependRecentCheck(draft, username, 'captcha', now);
        });
        store.flush();
        publishSnapshot();
        return;
    }

    if (result.outcome === 'auth_error') {
        running = false;
        rateLimitUntil = 0;
        cooldownUntil = 0;
        checksSinceCooldown = 0;
        consecutiveErrors = 0;
        clearLoopTimer();
        store.update((draft) => {
            draft.lastStatus = 'paused_error';
            draft.lastMessage = result.message || 'Discord rejected check.';
            draft.lastCheckedName = username;
            draft.lastCheckedResult = 'error';
            draft.lastCheckedAt = now;
            prependRecentCheck(draft, username, 'error', now);
        });
        store.flush();
        publishSnapshot();
        return;
    }

    rateLimitUntil = 0;

    if (result.outcome === 'available') {
        consecutiveErrors = 0;
        const nextState = store.update((draft) => {
            draft.cursor += 1;
            draft.checkedCount += 1;
            draft.lastCheckedName = username;
            draft.lastCheckedResult = 'available';
            draft.lastCheckedAt = now;
            draft.lastMessage = `Available username found: ${username}`;
            prependAvailable(draft, username, now, activeAccountIndex);
            prependRecentCheck(draft, username, 'available', now);
        });
        store.flush();
        notifyAvailableWebhook(username, client, activeAccountIndex);
        scheduleAfterCompletedCheck(nextState, token);
        return;
    }

    if (result.outcome === 'taken') {
        consecutiveErrors = 0;
        const nextState = store.update((draft) => {
            draft.cursor += 1;
            draft.checkedCount += 1;
            draft.takenCount += 1;
            draft.lastCheckedName = username;
            draft.lastCheckedResult = 'taken';
            draft.lastCheckedAt = now;
            draft.lastMessage = 'Scanning username queue...';
            prependRecentCheck(draft, username, 'taken', now);
        });
        scheduleAfterCompletedCheck(nextState, token);
        return;
    }

    // Generic error outcome
    consecutiveErrors += 1;
    const reachedErrorLimit = consecutiveErrors >= MAX_CONSECUTIVE_ERRORS;
    const nextState = store.update((draft) => {
        draft.cursor += 1;
        draft.checkedCount += 1;
        draft.errorCount += 1;
        draft.lastCheckedName = username;
        draft.lastCheckedResult = 'error';
        draft.lastCheckedAt = now;
        if (reachedErrorLimit) {
            draft.lastStatus = 'paused_error';
            draft.lastMessage = `Paused after ${MAX_CONSECUTIVE_ERRORS} consecutive errors (${result.message || 'Unknown error'}).`;
        } else {
            draft.lastMessage = result.message || 'Check error.';
        }
        prependRecentCheck(draft, username, 'error', now);
    });

    if (reachedErrorLimit) {
        running = false;
        cooldownUntil = 0;
        checksSinceCooldown = 0;
        clearLoopTimer();
        store.flush();
        publishSnapshot();
        return;
    }

    scheduleAfterCompletedCheck(nextState, token);
}

function start(getClientFn, accountIndex) {
    ensureQueueLoaded();
    if (queue.length === 0) {
        throw createHttpError('Username queue is empty. Generate a batch or add usernames first.', 400);
    }

    const current = store.peek();
    if (current.cursor >= queue.length) {
        throw createHttpError('Queue scan is already completed. Generate a new batch or add more usernames.', 400);
    }

    const client = typeof getClientFn === 'function' ? getClientFn() : null;
    if (!client || !client.token) {
        throw createHttpError('Active Discord client is not ready or token is unavailable.', 503);
    }

    const normalizedAcc = Number.isInteger(Number(accountIndex)) && Number(accountIndex) > 0
        ? Number(accountIndex)
        : 1;

    clientProvider = getClientFn;
    activeAccountIndex = normalizedAcc;

    if (running) {
        return getSnapshot();
    }

    running = true;
    rateLimitUntil = 0;
    cooldownUntil = 0;
    checksSinceCooldown = 0;
    consecutiveErrors = 0;
    loopToken += 1;
    const myToken = loopToken;

    store.update((draft) => {
        draft.lastStatus = 'running';
        draft.lastMessage = 'Scanning username queue...';
    });

    const snapshot = publishSnapshot();
    scheduleNextTick(50, myToken);
    return snapshot;
}

function clear(target = 'queue') {
    const safeTarget = String(target || '').toLowerCase();
    if (!['queue', 'available', 'all'].includes(safeTarget)) {
        throw createHttpError('Invalid clear target. Expected "queue", "available", or "all".', 400);
    }

    ensureQueueLoaded();

    if (safeTarget === 'queue' || safeTarget === 'all') {
        stop('Cleared username queue.');
        cooldownUntil = 0;
        checksSinceCooldown = 0;
        queue = [];
        queueSet = new Set();
        saveQueueToDisk();
        store.update((draft) => {
            draft.cursor = 0;
            draft.checkedCount = 0;
            draft.takenCount = 0;
            draft.errorCount = 0;
            draft.rateLimitHits = 0;
            draft.recentChecks = [];
            draft.lastCheckedName = '';
            draft.lastCheckedResult = '';
            draft.lastCheckedAt = 0;
            draft.lastStatus = 'idle';
            draft.lastMessage = safeTarget === 'all'
                ? 'Cleared username queue and available list.'
                : 'Cleared username queue.';
            if (safeTarget === 'all') {
                draft.available = [];
            }
        });
    } else {
        store.update((draft) => {
            draft.available = [];
            draft.lastMessage = 'Cleared available usernames list.';
        });
    }

    store.flush();
    return publishSnapshot();
}

function exportText(type = 'available') {
    const safeType = String(type || 'available').toLowerCase();
    if (safeType !== 'available' && safeType !== 'queue') {
        throw createHttpError('Invalid export type. Expected "available" or "queue".', 400);
    }
    if (safeType === 'available') {
        const state = store.get();
        const names = (state.available || []).map((entry) => entry.username).filter(Boolean);
        return names.length > 0 ? `${names.join('\n')}\n` : '';
    }
    ensureQueueLoaded();
    return queue.length > 0 ? `${queue.join('\n')}\n` : '';
}

module.exports = {
    generateBatch,
    addManualNames,
    updateConfig,
    checkUsernameOnce,
    checkOneNow,
    start,
    stop,
    getSnapshot,
    clear,
    exportText,
    isValidUsername,
    MAX_QUEUE_SIZE,
    MIN_DELAY_MS,
    MAX_DELAY_MS,
    DEFAULT_DELAY_MS,
    DEFAULT_COOLDOWN_EVERY,
    DEFAULT_COOLDOWN_MINUTES,
    STATE_FILE,
    QUEUE_FILE,
};
