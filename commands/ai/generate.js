// Dipindah verbatim dari commands/aiManager.js (#26c).
const { loadData } = require('./config');
const { getContext, addHistory, normalizeContent } = require('./history');
const { pickFallbackModels } = require('./models');
const { breakerTripped, breakerRecordFailure, breakerReset } = require('./breaker');
const { getWorkingClient, resetResolvedClient } = require('./client');

function buildCurrentUserMessage(userContent, imageUrl = null) {
    const text = normalizeContent(userContent).trim() || 'Jelaskan gambar ini.';

    if (!imageUrl) {
        return {
            role: 'user',
            content: text
        };
    }

    return {
        role: 'user',
        content: [
            {
                type: 'text',
                text
            },
            {
                type: 'image_url',
                image_url: {
                    url: imageUrl
                }
            }
        ]
    };
}

function stripThink(text) {
    return String(text || '').replace(/<think>[\s\S]*?(?:<\/think>|$)\s*/gi, '').trim();
}

// Core Chat Function
async function generateReply(userId, userContent, imageUrl = null) {
    const config = loadData();
    const messages = getContext(userId, config);

    // Model diambil dari env (AI_MODEL) agar tidak hardcode.
    let modelName = process.env.AI_MODEL || "meta-llama/llama-4-scout-17b-16e-instruct";
    let temp = 0.7;
    let maxTokens = 4096;

    const currentMessage = buildCurrentUserMessage(userContent, imageUrl);
    messages.push(currentMessage);

    // Circuit breaker: kalau lagi cooldown, jangan kirim request ke endpoint.
    if (breakerTripped()) {
        console.warn('[AI] Breaker aktif, request dilewati.');
        return "AI lagi cooldown, coba lagi beberapa saat.";
    }

    // Susun urutan percobaan: model utama + fallback dari /v1/models.
    const candidates = [modelName];
    try {
        candidates.push(...(await pickFallbackModels(modelName)));
    } catch (_) {}

    let lastError = null;

    const openai = await getWorkingClient();

    for (let i = 0; i < candidates.length; i++) {
        const attemptModel = candidates[i];
        try {
            const completion = await openai.chat.completions.create({
                model: attemptModel,
                messages,
                temperature: temp,
                top_p: 0.9,
                max_tokens: maxTokens,
                stream: true
            });

            let fullContent = "";

            for await (const chunk of completion) {
                const delta = chunk.choices[0]?.delta;
                if (delta?.content) {
                    fullContent += delta.content;
                }
            }

            fullContent = stripThink(fullContent);

            const usedFallback = i > 0;
            console.log(`\n[AI] Reply complete (Model: ${attemptModel}${usedFallback ? ' [fallback]' : ''}${imageUrl ? ', vision' : ''}).`);
            console.log(`[AI] Content preview: "${fullContent.substring(0, 200)}"`);

            if (fullContent.trim()) {
                const historyContent = imageUrl
                    ? `${normalizeContent(userContent)}\n[Image: ${imageUrl}]`
                    : normalizeContent(userContent);

                await addHistory(userId, historyContent, fullContent);
            }

            breakerReset();
            return fullContent || "AI tidak ngasih output.";

        } catch (error) {
            lastError = error;
            // Connection error -> endpoint bisa berubah status, paksa re-probe nanti.
            if (/fetch failed|connection|ECONN|ETIMEDOUT|ENOTFOUND|bad port/i.test(
                String(error?.message || '') + String(error?.cause?.message || '')
            )) {
                resetResolvedClient();
            }
            console.error(`[AI] Error with model "${attemptModel}"${i < candidates.length - 1 ? ', trying fallback...' : ' (no more fallbacks)'}`);
        }
    }

    breakerRecordFailure();

    const error = lastError;
    console.error("[AI] Error generating reply:", error);

    const msg = error?.error?.message || error?.message || '';

    if (imageUrl && /image|vision|content|messages/i.test(msg)) {
        return `Gagal baca gambar. Kemungkinan URL attachment Discord tidak bisa diakses model / model vision sedang nolak request. Coba upload gambar langsung, lalu reply gambar itu pakai .ai jelasin gambar ini.`;
    }

    return "what you mean?";
}

module.exports = { generateReply, buildCurrentUserMessage, stripThink };
