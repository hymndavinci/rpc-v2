const fs = require('fs');
const path = require('path');
const { atomicWriteJson } = require('../utils/atomicJson');

const DATA_DIR = path.join(__dirname, '..', 'data');
function getCachePath(accountIndex) {
    const suffix = accountIndex ? `_account_${accountIndex}` : '';
    return path.join(DATA_DIR, `quest_watcher_seen${suffix}.json`);
}
const CATALOG_URL = 'https://discordquest.com/';

const watchers = new Map();


function createQuestManagerBridge(token, options) {
    const QuestManagerBridge = require('./manager');
    return new QuestManagerBridge(token, options);
}

function getFetch() {
    if (typeof fetch === 'function') return fetch;
    try { return require('undici').fetch; } catch (_) { return null; }
}

function boolEnv(name, fallback) {
    const raw = process.env[name];
    if (raw === undefined || raw === null || raw === '') return fallback;
    return !['0', 'false', 'off', 'no'].includes(String(raw).trim().toLowerCase());
}

function numberEnv(name, fallback, min, max) {
    const raw = Number(process.env[name]);
    if (!Number.isFinite(raw) || raw <= 0) return fallback;
    return Math.min(max, Math.max(min, raw));
}

function sleep(ms) {
    return new Promise(resolve => setTimeout(resolve, ms));
}

function normalizeQuestName(name = '') {
    return String(name)
        .replace(/[™®©]/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .toLowerCase();
}

function questKey(name = '') {
    return normalizeQuestName(name)
        .replace(/[^a-z0-9\u00c0-\uffff]+/gi, '-')
        .replace(/^-+|-+$/g, '');
}

function readJson(file, fallback) {
    try {
        if (!fs.existsSync(file)) return fallback;
        return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (_) {
        return fallback;
    }
}

function writeJson(file, data) {
    try {
        if (!fs.existsSync(path.dirname(file))) fs.mkdirSync(path.dirname(file), { recursive: true });
        atomicWriteJson(file, data, 2);
    } catch (e) {
        console.error('[QuestWatcher] Failed to write cache:', e.message);
    }
}

function readCache(accountIndex) {
    const data = readJson(getCachePath(accountIndex), null);
    if (!data || typeof data !== 'object') {
        return { seenKeys: [], lastCatalog: [], lastCheckedAt: null };
    }

    if (!Array.isArray(data.seenKeys)) data.seenKeys = [];
    if (!Array.isArray(data.lastCatalog)) data.lastCatalog = [];
    return data;
}

function saveCache(accountIndex, cache) {
    cache.lastCheckedAt = new Date().toISOString();
    writeJson(getCachePath(accountIndex), cache);
}

function safeCodePoint(cp, fallback) {
    return Number.isInteger(cp) && cp >= 0 && cp <= 0x10FFFF ? String.fromCodePoint(cp) : fallback;
}

function decodeHtmlEntities(value = '') {
    return String(value)
        .replace(/&#(\d+);/g, (m, n) => safeCodePoint(Number(n), m))
        .replace(/&#x([0-9a-f]+);/gi, (m, n) => safeCodePoint(parseInt(n, 16), m))
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&nbsp;/g, ' ');
}

function stripTags(value = '') {
    return decodeHtmlEntities(String(value).replace(/<[^>]*>/g, ' '));
}

function cleanTitle(title = '') {
    return String(title)
        .replace(/\s+/g, ' ')
        .replace(/^#+\s*/, '')
        .trim();
}

function isNoiseTitle(title) {
    const t = normalizeQuestName(title);
    if (!t) return true;
    if (t.length < 2 || t.length > 120) return true;
    return [
        'available quests',
        'regional restriction',
        'age group restriction',
        'filters',
        'reward',
        'quest type',
        'introducing discord quest orbs'
    ].includes(t);
}

function extractCatalogQuests(html) {
    const activeHtml = String(html || '');
    const quests = [];
    const seen = new Set();
    const h3Regex = /<h3\b[^>]*>([\s\S]*?)<\/h3>/gi;
    const matches = [];
    let match;

    while ((match = h3Regex.exec(activeHtml))) {
        matches.push({ index: match.index, titleHtml: match[1] });
    }

    for (let i = 0; i < matches.length; i++) {
        const current = matches[i];
        const nextIndex = matches[i + 1]?.index ?? Math.min(activeHtml.length, current.index + 1200);
        const chunk = activeHtml.slice(current.index, nextIndex);
        if (/Quest\s+ended/i.test(chunk)) continue;

        const name = cleanTitle(stripTags(current.titleHtml));
        if (isNoiseTitle(name)) continue;

        const key = questKey(name);
        if (!key || seen.has(key)) continue;
        seen.add(key);

        quests.push({
            name,
            key,
            raw: cleanTitle(stripTags(chunk)).slice(0, 500),
        });
    }

    return quests;
}

async function fetchCatalogQuests(logger = console.log) {
    const timeoutMs = numberEnv('QUEST_WATCHER_TIMEOUT_MS', 15000, 5000, 60000);
    const maxBytes = numberEnv('QUEST_WATCHER_MAX_HTML_BYTES', 5_000_000, 250_000, 8_000_000);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    if (typeof timer.unref === 'function') timer.unref();

    try {
        const fetchImpl = getFetch();
        if (!fetchImpl) throw new Error('global fetch/undici unavailable');

        const res = await fetchImpl(CATALOG_URL, {
            signal: controller.signal,
            headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Safari/537.36',
                'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
                'Accept-Language': 'en-US,en;q=0.9',
                'Cache-Control': 'no-cache',
            },
        });

        if (!res.ok) throw new Error(`catalog HTTP ${res.status}`);

        const html = await res.text();
        if (html.length > maxBytes) throw new Error(`catalog too large: ${html.length} bytes`);

        const quests = extractCatalogQuests(html);
        if (!quests.length) throw new Error('catalog parsed 0 quests');
        return quests;
    } finally {
        clearTimeout(timer);
    }
}

function questDisplayList(quests, limit = 8) {
    const names = quests.slice(0, limit).map(q => q.name).join(', ');
    return quests.length > limit ? `${names}, +${quests.length - limit} more` : names;
}

function getRemoteQuestName(quest) {
    return quest?.config?.messages?.quest_name || quest?.config?.application?.name || quest?.id || '';
}

class QuestCatalogWatcher {
    constructor({ token, accountIndex, logger }) {
        this.token = String(token || '').replace(/^Bot\s+/i, '').trim();
        this.accountIndex = accountIndex;
        this.logger = typeof logger === 'function' ? logger : console.log;
        this.startupTimer = null;
        this.interval = null;
        this.activeBridge = null;
        this.running = false;
        this.processing = false;
        this.started = false;
        this.stopped = false;
    }

    log(message) {
        this.logger(`[QuestWatcher] ${message}`);
    }

    start() {
        if (!this.token) {
            this.log(`Akun ${this.accountIndex}: token kosong, watcher skipped.`);
            return;
        }

        if (this.started) return;
        this.started = true;
        this.stopped = false;

        const intervalMs = numberEnv('QUEST_WATCHER_INTERVAL_MS', 12 * 60 * 60 * 1000, 5 * 60 * 1000, 24 * 60 * 60 * 1000);
        const baseInitialDelayMs = numberEnv('QUEST_WATCHER_INITIAL_DELAY_MS', 45 * 1000, 5 * 1000, 10 * 60 * 1000);
        const initialDelayMs = baseInitialDelayMs + Math.max(0, Number(this.accountIndex || 1) - 1) * 10 * 1000;

        this.log(`Akun ${this.accountIndex}: started. Interval ${Math.round(intervalMs / 3600000 * 10) / 10}h.`);

        const processOnStart = boolEnv('QUEST_WATCHER_PROCESS_ON_START', false);
        if (processOnStart) {
            this.startupTimer = setTimeout(() => {
                this.startupTimer = null;
                if (this.stopped) return;
                this.tick('startup').catch(e => this.log(`Akun ${this.accountIndex}: startup tick error: ${e.message}`));
            }, initialDelayMs);
            if (typeof this.startupTimer.unref === 'function') this.startupTimer.unref();
        }

        this.interval = setInterval(() => {
            if (this.stopped) return;
            this.tick('interval').catch(e => this.log(`Akun ${this.accountIndex}: interval tick error: ${e.message}`));
        }, intervalMs);

        if (typeof this.interval.unref === 'function') this.interval.unref();
    }

    stop() {
        this.stopped = true;
        this.started = false;
        if (this.startupTimer) {
            clearTimeout(this.startupTimer);
            this.startupTimer = null;
        }
        if (this.interval) {
            clearInterval(this.interval);
            this.interval = null;
        }
        if (this.activeBridge && typeof this.activeBridge.stopAll === 'function') {
            try { this.activeBridge.stopAll(); } catch {}
        }
    }

    async tick(reason) {
        if (this.running) return;
        if (this.processing) return;
        this.running = true;

        try {
            const cache = readCache(this.accountIndex);
            const catalog = await fetchCatalogQuests(this.logger);
            const currentKeys = new Set(catalog.map(q => q.key));
            const seenKeys = new Set(cache.seenKeys || []);
            const isFirstRun = seenKeys.size === 0;
            const processOnStart = boolEnv('QUEST_WATCHER_PROCESS_ON_START', false);
            const maxPendingRetries = numberEnv('QUEST_WATCHER_PENDING_RETRIES', 12, 1, 144);

            if (!cache.pendingKeys || typeof cache.pendingKeys !== 'object' || Array.isArray(cache.pendingKeys)) {
                cache.pendingKeys = {};
            }

            for (const key of Object.keys(cache.pendingKeys)) {
                if (!currentKeys.has(key)) delete cache.pendingKeys[key];
            }

            const pendingKeys = new Set(Object.keys(cache.pendingKeys));
            const newQuests = catalog.filter(q => !seenKeys.has(q.key) || pendingKeys.has(q.key));

            cache.seenKeys = Array.from(new Set([...seenKeys, ...currentKeys])).slice(-400);
            cache.lastCatalog = catalog.map(q => ({ name: q.name, key: q.key })).slice(0, 100);

            if (isFirstRun && !processOnStart) {
                saveCache(this.accountIndex, cache);
                this.log(`Akun ${this.accountIndex}: seeded ${catalog.length} catalog quests. No auto-run on first scan.`);
                return;
            }

            if (!newQuests.length) {
                saveCache(this.accountIndex, cache);
                if (reason === 'startup') this.log(`Akun ${this.accountIndex}: no new catalog quest.`);
                return;
            }

            this.log(`Akun ${this.accountIndex}: new/pending catalog quest(s): ${questDisplayList(newQuests)}`);
            const ranEligibleQuest = await this.tryRunEligibleQuests(newQuests);

            for (const quest of newQuests) {
                if (ranEligibleQuest) {
                    delete cache.pendingKeys[quest.key];
                    continue;
                }

                const prev = cache.pendingKeys[quest.key] || { attempts: 0, firstSeenAt: new Date().toISOString(), name: quest.name };
                prev.attempts = Number(prev.attempts || 0) + 1;
                prev.lastTriedAt = new Date().toISOString();
                prev.name = quest.name;

                if (prev.attempts < maxPendingRetries) cache.pendingKeys[quest.key] = prev;
                else delete cache.pendingKeys[quest.key];
            }

            saveCache(this.accountIndex, cache);
        } catch (e) {
            this.log(`Akun ${this.accountIndex}: check failed: ${e.message}`);
        } finally {
            this.running = false;
        }
    }

    async fetchValidAccountQuests() {
        const bridge = createQuestManagerBridge(this.token, {
            accountIndex: this.accountIndex,
            consoleLog: false,
            source: 'watcher-preflight',
        });

        try {
            const manager = await bridge.client.fetchQuests();
            return manager.filterQuestsValid();
        } finally {
            try {
                if (bridge.client?.websocketManager?.destroy) await bridge.client.websocketManager.destroy().catch(() => {});
            } catch (_) {}
        }
    }

    async tryRunEligibleQuests(newCatalogQuests) {
        if (this.processing) return false;
        this.processing = true;

        try {
            const validQuests = await this.fetchValidAccountQuests();
            if (!validQuests.length) {
                this.log(`Akun ${this.accountIndex}: no eligible quest in /quests/@me. Skipped.`);
                return false;
            }

            const catalogNameKeys = new Set(newCatalogQuests.map(q => q.key));
            const matched = validQuests.filter(q => catalogNameKeys.has(questKey(getRemoteQuestName(q))));

            if (matched.length) {
                this.log(`Akun ${this.accountIndex}: eligible match: ${matched.map(getRemoteQuestName).join(', ')}`);
            } else {
                this.log(`Akun ${this.accountIndex}: ${validQuests.length} eligible quest(s) found in /quests/@me, but name did not exactly match catalog. Running valid quest protocol anyway.`);
            }

            const bridge = createQuestManagerBridge(this.token, {
                accountIndex: this.accountIndex,
                consoleLog: true,
                source: 'watcher',
            });
            this.activeBridge = bridge;

            try {
                const result = await bridge.startAll();
                return Boolean(result && result.ok === true);
            } finally {
                if (this.activeBridge === bridge) this.activeBridge = null;
                try {
                    if (bridge.client?.websocketManager?.destroy) await bridge.client.websocketManager.destroy().catch(() => {});
                } catch {}
            }
        } finally {
            this.processing = false;
        }
    }
}

function startQuestCatalogWatcher(options) {
    if (!boolEnv('QUEST_WATCHER_ENABLED', true)) return null;

    const key = String(options.accountIndex || options.token || 'default');
    if (watchers.has(key)) return watchers.get(key);

    const watcher = new QuestCatalogWatcher(options);
    watchers.set(key, watcher);
    watcher.start();
    return watcher;
}

function stopAll() {
    for (const watcher of watchers.values()) {
        try { watcher.stop(); } catch {}
    }
    watchers.clear();
}

module.exports = {
    startQuestCatalogWatcher,
    stopAll,
    close: stopAll,
    fetchCatalogQuests,
    extractCatalogQuests,
    normalizeQuestName,
};
