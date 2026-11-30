// Dipindah verbatim dari commands/aiManager.js (#26c).
const { candidateBaseURLs } = require('./discovery');

let _OpenAI = null;
const clientCache = new Map();

function getClient(baseURL) {
    if (!clientCache.has(baseURL)) {
        if (!_OpenAI) _OpenAI = require('openai');
        clientCache.set(baseURL, new _OpenAI({
            apiKey: process.env.AI_API,
            baseURL,
            timeout: 120 * 1000
        }));
    }
    return clientCache.get(baseURL);
}

async function probeBaseURL(base) {
    try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 5000);
        const res = await fetch(`${base}/models`, {
            headers: { Authorization: `Bearer ${process.env.AI_API || ''}` },
            signal: ctrl.signal
        });
        clearTimeout(timer);
        return res.status < 500;
    } catch (e) {
        // Log penyebabnya biar jelas: refused = host nyampe tapi service mati,
        // timeout/unreachable = keblokir firewall / salah IP.
        const cause = e?.cause?.code || e?.name || 'error';
        console.warn(`[AI] Probe gagal (${cause}): ${base}`);
        return false;
    }
}

let resolvedClient = null;

async function getWorkingClient() {
    if (resolvedClient) return resolvedClient;
    for (const base of candidateBaseURLs()) {
        if (await probeBaseURL(base)) {
            console.log(`[AI] Endpoint OK: ${base}`);
            resolvedClient = getClient(base);
            return resolvedClient;
        }
        console.warn(`[AI] Endpoint unreachable, skipping: ${base}`);
    }
    // Semua kandidat gagal probe — pakai primary saja dan biarkan error handling
    // + circuit breaker yang bekerja sampai percobaan berikutnya.
    console.warn('[AI] Semua kandidat endpoint gagal probe, pakai primary.');
    resolvedClient = getClient(candidateBaseURLs()[0]);
    return resolvedClient;
}

function resetResolvedClient() {
    resolvedClient = null;
}

module.exports = { getClient, probeBaseURL, getWorkingClient, resetResolvedClient };
