// Dipindah verbatim dari commands/aiManager.js (#26c).
// ---- Circuit breaker anti-spam ----
// Kalau semua model gagal (endpoint mati/rate-limit), jangan terus spam request.
// Cooldown naik eksponensial: 30s -> 1m -> 2m -> ... max 10 menit.
const BREAKER_BASE_MS = 30 * 1000;
const BREAKER_MAX_MS = 10 * 60 * 1000;
let breaker = { until: 0, fails: 0 };

function breakerTripped() {
    return Date.now() < breaker.until;
}

function breakerRecordFailure() {
    const delay = Math.min(BREAKER_BASE_MS * 2 ** breaker.fails, BREAKER_MAX_MS);
    breaker.fails += 1;
    breaker.until = Date.now() + delay;
    console.warn(`[AI] Breaker ON: semua model gagal, cooldown ${Math.round(delay / 1000)}s.`);
}

function breakerReset() {
    if (breaker.fails > 0) console.log('[AI] Breaker OFF: request sukses lagi.');
    breaker = { until: 0, fails: 0 };
}

module.exports = { breakerTripped, breakerRecordFailure, breakerReset };
