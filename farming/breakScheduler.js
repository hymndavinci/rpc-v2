'use strict';

/**
 * breakScheduler.js — Randomized periodic/long breaks and daily quiet-hours
 * scheduler for Virtual Fisher automation.
 */

const DEFAULT_BREAK_CONFIG = Object.freeze({
    enabled: true,
    workMin: 45,
    workMax: 90,
    restMin: 10,
    restMax: 25,
    longBreakEvery: 3,
    longRestMin: 35,
    longRestMax: 65,
    quietStart: '23:30',
    quietEnd: '06:30',
    quietJitterMin: 20,
    timezone: '',
});

const DAY_MS = 24 * 60 * 60 * 1000;
const MIN_MS = 60 * 1000;

function clampNumber(value, fallback, min, max, isInt = false) {
    const num = Number(value);
    if (!Number.isFinite(num)) return fallback;
    const clamped = Math.min(max, Math.max(min, num));
    return isInt ? Math.round(clamped) : clamped;
}

function parseHHMM(raw) {
    const text = String(raw || '').trim();
    const match = /^(\d{1,2}):(\d{2})$/.exec(text);
    if (!match) return null;
    const hour = Number(match[1]);
    const minute = Number(match[2]);
    if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
    return {
        hour,
        minute,
        totalMinutes: hour * 60 + minute,
        formatted: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    };
}

function normalizeQuietTime(rawValue, defaultValue) {
    if (rawValue === undefined) return defaultValue;
    if (rawValue === null) return '';
    const trimmed = String(rawValue).trim();
    if (!trimmed) return '';
    const lower = trimmed.toLowerCase();
    if (lower === 'off' || lower === 'none') return '';
    const parsed = parseHHMM(trimmed);
    return parsed ? parsed.formatted : '';
}

function normalizeBreakConfig(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};

    const enabled = src.enabled === undefined ? DEFAULT_BREAK_CONFIG.enabled : Boolean(src.enabled);
    const workMin = clampNumber(src.workMin, DEFAULT_BREAK_CONFIG.workMin, 1, 1440);
    const workMax = clampNumber(src.workMax, DEFAULT_BREAK_CONFIG.workMax, workMin, 1440);
    const restMin = clampNumber(src.restMin, DEFAULT_BREAK_CONFIG.restMin, 1, 720);
    const restMax = clampNumber(src.restMax, DEFAULT_BREAK_CONFIG.restMax, restMin, 720);
    const longBreakEvery = clampNumber(src.longBreakEvery, DEFAULT_BREAK_CONFIG.longBreakEvery, 0, 100, true);
    const longRestMin = clampNumber(src.longRestMin, DEFAULT_BREAK_CONFIG.longRestMin, 1, 720);
    const longRestMax = clampNumber(src.longRestMax, DEFAULT_BREAK_CONFIG.longRestMax, longRestMin, 720);
    const quietStart = normalizeQuietTime(src.quietStart, DEFAULT_BREAK_CONFIG.quietStart);
    const quietEnd = normalizeQuietTime(src.quietEnd, DEFAULT_BREAK_CONFIG.quietEnd);
    const quietJitterMin = clampNumber(src.quietJitterMin, DEFAULT_BREAK_CONFIG.quietJitterMin, 0, 180, true);
    const timezone = typeof src.timezone === 'string' ? src.timezone.trim().slice(0, 64) : DEFAULT_BREAK_CONFIG.timezone;

    return {
        enabled,
        workMin,
        workMax,
        restMin,
        restMax,
        longBreakEvery,
        longRestMin,
        longRestMax,
        quietStart,
        quietEnd,
        quietJitterMin,
        timezone,
    };
}

function formatDuration(ms) {
    const totalSec = Math.max(0, Math.round((Number(ms) || 0) / 1000));
    const hours = Math.floor(totalSec / 3600);
    const minutes = Math.floor((totalSec % 3600) / 60);
    const seconds = totalSec % 60;

    if (hours > 0) {
        return `${hours}h ${String(minutes).padStart(2, '0')}m`;
    }
    if (minutes > 0) {
        return seconds > 0 ? `${minutes}m ${String(seconds).padStart(2, '0')}s` : `${minutes}m`;
    }
    return `${seconds}s`;
}

function getLocalOffsetMinutes(atMs) {
    const offset = -new Date(atMs).getTimezoneOffset();
    return offset === 0 ? 0 : offset;
}

/**
 * Returns timezone offset in signed minutes East of UTC (e.g. UTC+7 -> +420, UTC-5 -> -300).
 * Supports blank (local system tz), '+7', 'UTC+7', 'GMT+7', '+07:30', '-5', and IANA names.
 */
function parseOffsetMinutes(tzSpec, atMs = Date.now()) {
    const text = typeof tzSpec === 'string' ? tzSpec.trim() : '';
    if (!text) return getLocalOffsetMinutes(atMs);

    const lower = text.toLowerCase();
    if (lower === 'utc' || lower === 'gmt' || lower === 'z') return 0;

    const offsetMatch = /^(?:utc|gmt)?\s*([+-])\s*(\d{1,2})(?::?(\d{2}))?$/i.exec(text);
    if (offsetMatch) {
        const sign = offsetMatch[1] === '+' ? 1 : -1;
        const hrs = Number(offsetMatch[2]);
        const mins = Number(offsetMatch[3] || '0');
        if (hrs <= 14 && mins < 60) {
            const total = sign * (hrs * 60 + mins);
            return total === 0 ? 0 : total;
        }
    }

    try {
        if (typeof Intl !== 'undefined' && typeof Intl.DateTimeFormat === 'function') {
            const dtf = new Intl.DateTimeFormat('en-US', {
                timeZone: text,
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
                second: '2-digit',
                hourCycle: 'h23',
            });
            const parts = dtf.formatToParts(new Date(atMs));
            const map = {};
            for (const p of parts) {
                if (p.type !== 'literal') map[p.type] = Number(p.value);
            }
            if (
                Number.isFinite(map.year) &&
                Number.isFinite(map.month) &&
                Number.isFinite(map.day) &&
                Number.isFinite(map.hour) &&
                Number.isFinite(map.minute) &&
                Number.isFinite(map.second)
            ) {
                const asUtcMs = Date.UTC(
                    map.year,
                    map.month - 1,
                    map.day,
                    map.hour === 24 ? 0 : map.hour,
                    map.minute,
                    map.second
                );
                const truncatedAtMs = Math.floor(atMs / 1000) * 1000;
                const diffMin = Math.round((asUtcMs - truncatedAtMs) / MIN_MS);
                return diffMin === 0 ? 0 : diffMin;
            }
        }
    } catch {
        // Fallback to local system timezone below
    }

    return getLocalOffsetMinutes(atMs);
}

function randomUniform(min, max) {
    if (max <= min) return min;
    return min + Math.random() * (max - min);
}

function mulberry32(seed) {
    let a = seed >>> 0;
    return function next() {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = Math.imul(a ^ (a >>> 15), 1 | a);
        t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

class BreakScheduler {
    constructor(config, hooks = {}) {
        this.config = normalizeBreakConfig(config);
        this.hooks = hooks && typeof hooks === 'object' ? hooks : {};

        this._jitterSalt = Math.floor(Math.random() * 1e9) + 1;
        this._dailyJitterCache = new Map();

        this.onBreak = false;
        this.isQuiet = false;
        this.reason = '';
        this.wakeAt = 0;
        this.lastBreakEndMs = Date.now();
        this.currentWorkIntervalMs = 0;
        this.breaksTaken = 0;
        this.quietOverrideUntil = 0;
        this.pausedAtMs = 0;

        this.reset(Date.now());
    }

    _emitBreakStart(info) {
        if (typeof this.hooks.onBreakStart === 'function') {
            try {
                this.hooks.onBreakStart(info);
            } catch {
                // Ignore hook errors
            }
        }
    }

    _emitBreakEnd(info) {
        if (typeof this.hooks.onBreakEnd === 'function') {
            try {
                this.hooks.onBreakEnd(info);
            } catch {
                // Ignore hook errors
            }
        }
    }

    _rollWorkInterval() {
        if (!this.config.enabled || this.config.workMax <= 0) {
            this.currentWorkIntervalMs = 0;
            return;
        }
        this.currentWorkIntervalMs = Math.round(
            randomUniform(this.config.workMin, this.config.workMax) * MIN_MS
        );
    }

    _computeNextBreakInMs(nowMs) {
        if (!this.config.enabled || this.onBreak || this.currentWorkIntervalMs <= 0) {
            return 0;
        }
        const refMs = this.pausedAtMs > 0 ? this.pausedAtMs : nowMs;
        return Math.max(0, (this.lastBreakEndMs + this.currentWorkIntervalMs) - refMs);
    }

    _dailyJitter(dayOrdinal, maxJitter) {
        if (maxJitter <= 0) return [0, 0];
        const key = `${dayOrdinal}:${maxJitter}`;
        const cached = this._dailyJitterCache.get(key);
        if (cached) return cached;

        const seed = (Math.imul(dayOrdinal, 1000003) ^ this._jitterSalt) >>> 0;
        const rng = mulberry32(seed);
        const span = maxJitter * 2 + 1;
        const jStart = Math.floor(rng() * span) - maxJitter;
        const jEnd = Math.floor(rng() * span) - maxJitter;
        const pair = [jStart, jEnd];

        if (this._dailyJitterCache.size > 14) {
            this._dailyJitterCache.clear();
        }
        this._dailyJitterCache.set(key, pair);
        return pair;
    }

    updateConfig(config) {
        const prevEnabled = this.config.enabled;
        this.config = normalizeBreakConfig(config);
        this._dailyJitterCache.clear();

        if (!this.config.enabled && this.onBreak) {
            const prevReason = this.reason;
            this.onBreak = false;
            this.isQuiet = false;
            this.reason = '';
            this.wakeAt = 0;
            this._emitBreakEnd({ reason: prevReason, interrupted: true });
        } else if (this.config.enabled && (!prevEnabled || this.currentWorkIntervalMs <= 0)) {
            this._rollWorkInterval();
        }

        return { ...this.config };
    }

    reset(nowMs = Date.now()) {
        this.onBreak = false;
        this.isQuiet = false;
        this.reason = '';
        this.wakeAt = 0;
        this.pausedAtMs = 0;
        this.lastBreakEndMs = nowMs;
        this._rollWorkInterval();
    }

    onPauseStart(nowMs = Date.now()) {
        if (this.pausedAtMs === 0) {
            this.pausedAtMs = nowMs;
        }
    }

    onPauseEnd(nowMs = Date.now()) {
        if (this.pausedAtMs > 0) {
            const delta = Math.max(0, nowMs - this.pausedAtMs);
            this.lastBreakEndMs += delta;
            this.pausedAtMs = 0;
        }
    }

    quietHoursRemaining(nowMs = Date.now()) {
        if (!this.config.enabled) return { remainingMs: 0, wakeAt: 0 };

        const startHM = parseHHMM(this.config.quietStart);
        const endHM = parseHHMM(this.config.quietEnd);
        if (!startHM || !endHM) return { remainingMs: 0, wakeAt: 0 };

        const startMin = startHM.totalMinutes;
        const endMin = endHM.totalMinutes;
        if (startMin === endMin) return { remainingMs: 0, wakeAt: 0 };

        const offsetMin = parseOffsetMinutes(this.config.timezone, nowMs);
        const offsetMs = offsetMin * MIN_MS;
        const localDate = new Date(nowMs + offsetMs);
        const localMidnightUtcMs = Date.UTC(
            localDate.getUTCFullYear(),
            localDate.getUTCMonth(),
            localDate.getUTCDate()
        );

        const isDaytime = endMin > startMin;
        const windowMins = isDaytime ? (endMin - startMin) : ((1440 - startMin) + endMin);
        // Strictly < windowMins / 3
        const maxAllowedJitter = Math.max(0, Math.ceil(windowMins / 3) - 1);
        const maxJitter = Math.min(this.config.quietJitterMin, maxAllowedJitter);

        for (const dayOffset of [-1, 0]) {
            const dayStartLocalMs = localMidnightUtcMs + dayOffset * DAY_MS;
            const dayOrdinal = Math.floor(dayStartLocalMs / DAY_MS);
            const [jStart, jEnd] = this._dailyJitter(dayOrdinal, maxJitter);

            const winStartLocalMs = dayStartLocalMs + (startMin + jStart) * MIN_MS;
            const endDayBaseMs = isDaytime ? dayStartLocalMs : (dayStartLocalMs + DAY_MS);
            const winEndLocalMs = endDayBaseMs + (endMin + jEnd) * MIN_MS;

            const winStartMs = winStartLocalMs - offsetMs;
            const winEndMs = winEndLocalMs - offsetMs;

            if (nowMs >= winStartMs && nowMs < winEndMs) {
                return {
                    remainingMs: winEndMs - nowMs,
                    wakeAt: winEndMs,
                };
            }
        }

        return { remainingMs: 0, wakeAt: 0 };
    }

    check(nowMs = Date.now()) {
        if (!this.config.enabled) {
            if (this.onBreak) {
                const prevReason = this.reason;
                this.onBreak = false;
                this.isQuiet = false;
                this.reason = '';
                this.wakeAt = 0;
                this._emitBreakEnd({ reason: prevReason, interrupted: true });
            }
            return {
                onBreak: false,
                remainingMs: 0,
                reason: '',
                wakeAt: 0,
                nextBreakInMs: 0,
            };
        }

        if (this.onBreak) {
            if (nowMs >= this.wakeAt) {
                const prevReason = this.reason;
                this.onBreak = false;
                this.isQuiet = false;
                this.reason = '';
                this.wakeAt = 0;
                this.lastBreakEndMs = nowMs;
                this._rollWorkInterval();
                this._emitBreakEnd({ reason: prevReason, interrupted: false });

                return {
                    onBreak: false,
                    endedNow: true,
                    remainingMs: 0,
                    reason: '',
                    wakeAt: 0,
                    nextBreakInMs: this._computeNextBreakInMs(nowMs),
                };
            }

            return {
                onBreak: true,
                remainingMs: Math.max(0, this.wakeAt - nowMs),
                reason: this.reason,
                wakeAt: this.wakeAt,
                nextBreakInMs: 0,
            };
        }

        // 1. Quiet hours check
        const quiet = this.quietHoursRemaining(nowMs);
        if (quiet.remainingMs > 0 && nowMs >= this.quietOverrideUntil) {
            const reason = `Quiet hours (${this.config.quietStart}-${this.config.quietEnd})`;
            this.onBreak = true;
            this.isQuiet = true;
            this.reason = reason;
            this.wakeAt = quiet.wakeAt;
            this._emitBreakStart({
                reason,
                durationMs: quiet.remainingMs,
                wakeAt: quiet.wakeAt,
                isQuiet: true,
            });
            return {
                onBreak: true,
                startedNow: true,
                remainingMs: quiet.remainingMs,
                reason,
                wakeAt: quiet.wakeAt,
                nextBreakInMs: 0,
            };
        }

        // 2. Periodic short / long break check
        if (this.currentWorkIntervalMs <= 0) {
            this._rollWorkInterval();
        }
        if (this.currentWorkIntervalMs > 0 && (nowMs - this.lastBreakEndMs) >= this.currentWorkIntervalMs) {
            this.breaksTaken += 1;
            const isLong =
                this.config.longBreakEvery > 0 &&
                this.breaksTaken % this.config.longBreakEvery === 0;
            const minRest = isLong ? this.config.longRestMin : this.config.restMin;
            const maxRest = isLong ? this.config.longRestMax : this.config.restMax;
            const durationMs = Math.round(randomUniform(minRest, maxRest) * MIN_MS);
            const reason = isLong ? 'Long break' : 'Scheduled break';

            if (durationMs > 0) {
                const wakeAt = nowMs + durationMs;
                this.onBreak = true;
                this.isQuiet = false;
                this.reason = reason;
                this.wakeAt = wakeAt;
                this._emitBreakStart({
                    reason,
                    durationMs,
                    wakeAt,
                    isQuiet: false,
                });
                return {
                    onBreak: true,
                    startedNow: true,
                    remainingMs: durationMs,
                    reason,
                    wakeAt,
                    nextBreakInMs: 0,
                };
            }

            this.lastBreakEndMs = nowMs;
            this._rollWorkInterval();
        }

        return {
            onBreak: false,
            remainingMs: 0,
            reason: '',
            wakeAt: 0,
            nextBreakInMs: this._computeNextBreakInMs(nowMs),
        };
    }

    skipBreak(nowMs = Date.now()) {
        if (!this.onBreak) return false;

        const prevReason = this.reason;
        if (this.isQuiet) {
            this.quietOverrideUntil = this.wakeAt;
        }
        this.onBreak = false;
        this.isQuiet = false;
        this.reason = '';
        this.wakeAt = 0;
        this.lastBreakEndMs = nowMs;
        this._rollWorkInterval();
        this._emitBreakEnd({ reason: prevReason, interrupted: true });
        return true;
    }

    getStatus(nowMs = Date.now()) {
        const remainingMs = this.onBreak ? Math.max(0, this.wakeAt - nowMs) : 0;
        const nextBreakInMs = this._computeNextBreakInMs(nowMs);
        return {
            enabled: this.config.enabled,
            onBreak: this.onBreak,
            remainingMs,
            remainingText: remainingMs > 0 ? formatDuration(remainingMs) : '',
            reason: this.onBreak ? this.reason : '',
            wakeAt: this.onBreak ? this.wakeAt : 0,
            nextBreakInMs,
            nextBreakText: nextBreakInMs > 0 ? formatDuration(nextBreakInMs) : '',
            breaksTaken: this.breaksTaken,
        };
    }
}

module.exports = {
    DEFAULT_BREAK_CONFIG,
    normalizeBreakConfig,
    formatDuration,
    parseOffsetMinutes,
    BreakScheduler,
};
