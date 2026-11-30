// Dipindah verbatim dari commands/aiManager.js (#26c).
const { getWorkingClient } = require('./client');

// ---- Model fallback (daftar model selalu diambil dari /v1/models) ----
const MODEL_LIST_TTL = 10 * 60 * 1000;
const MODEL_LIST_TIMEOUT_MS = 10 * 1000;
const MODEL_LIST_FAIL_COOLDOWN_MS = 60 * 1000;
let modelListCache = { at: 0, ids: [] };
let modelListFailUntil = 0;

async function getAvailableModels() {
    const now = Date.now();
    if (modelListCache.ids.length && now - modelListCache.at < MODEL_LIST_TTL) {
        return modelListCache.ids;
    }
    // Baru saja gagal? Jangan tunggu timeout lagi, pakai cache (bisa jadi kosong).
    if (now < modelListFailUntil) return modelListCache.ids;

    try {
        const client = await getWorkingClient();
        const list = await Promise.race([
            client.models.list(),
            new Promise((_, reject) =>
                setTimeout(() => reject(new Error('models list timeout')), MODEL_LIST_TIMEOUT_MS)
            )
        ]);
        const ids = (list.data || []).map(m => m.id).filter(Boolean);
        if (ids.length) {
            modelListCache = { at: now, ids };
        }
        return ids;
    } catch (e) {
        // Cooldown singkat biar request AI berikutnya nggak keblokir nunggu list lagi.
        modelListFailUntil = Date.now() + MODEL_LIST_FAIL_COOLDOWN_MS;
        console.error('[AI] Failed to fetch /models:', e.message);
        return modelListCache.ids; // pakai cache lama kalau ada
    }
}

// Pilih kandidat fallback: prioritas keluarga model sama, tier tertinggi dulu.
async function pickFallbackModels(failedModel) {
    const ids = await getAvailableModels();
    if (!ids.length) return [];

    const family = String(failedModel).includes('/')
        ? String(failedModel).split('/')[0]
        : '';

    const tierScore = (id) =>
        /extra-low/i.test(id) ? -1 :
        /-low/i.test(id) ? 1 :
        /-medium/i.test(id) ? 2 :
        /-high/i.test(id) ? 3 : 0;

    return ids
        .filter(id => id && id !== failedModel)
        .map(id => ({
            id,
            score:
                (family && id.startsWith(family + '/') ? 10 : 0) +
                (/gemini/i.test(id) ? 3 : 0) +
                tierScore(id)
        }))
        .sort((a, b) => b.score - a.score)
        .slice(0, 3)
        .map(x => x.id);
}

module.exports = { getAvailableModels, pickFallbackModels };
