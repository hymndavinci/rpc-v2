// Dipindah verbatim dari commands/aiManager.js (#26c).
const fs = require('fs');
const path = require('path');
const { getStore } = require('../../utils/jsonStore');

const HISTORY_PATH = path.join(__dirname, '../../data/chat_history.json');

function normalizeContent(content) {
    if (typeof content === 'string') return content;

    if (Array.isArray(content)) {
        return content
            .map(part => {
                if (typeof part === 'string') return part;
                if (part?.type === 'text') return part.text || '';
                if (part?.type === 'image_url') {
                    const url = part.image_url?.url || part.image_url || '';
                    return url ? `[Image: ${url}]` : '[Image]';
                }
                return '';
            })
            .filter(Boolean)
            .join('\n');
    }

    if (content && typeof content === 'object') {
        if (typeof content.text === 'string') return content.text;
        if (typeof content.content === 'string') return content.content;
        try {
            return JSON.stringify(content);
        } catch {
            return String(content);
        }
    }

    return String(content || '');
}

function sanitizeHistoryMessages(messages) {
    return messages
        .filter(msg => msg && typeof msg.role === 'string')
        .map(msg => ({
            role: msg.role === 'assistant' ? 'assistant' : 'user',
            content: normalizeContent(msg.content)
        }))
        .filter(msg => msg.content.trim().length > 0);
}

function sanitizeHistoryStore(history) {
    const h = history && typeof history === 'object' ? history : {};
    for (const userId of Object.keys(h)) {
        if (!Array.isArray(h[userId])) {
            h[userId] = [];
            continue;
        }
        h[userId] = sanitizeHistoryMessages(h[userId]);
    }
    return h;
}

// History ikut jsonStore (#21): dibaca per generateReply, ditulis per pesan
// AI — debounce flush menggabungkan tulis beruntun.
const historyStore = getStore(HISTORY_PATH, {
    defaultValue: () => ({}),
    indent: 4,
    normalize: sanitizeHistoryStore,
    onError: (e) => console.error('[AI Manager] Failed to load history, resetting memory:', e.message),
});

function loadHistory() {
    const dir = path.dirname(HISTORY_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    return historyStore.get();
}

function saveHistory(history) {
    const dir = path.dirname(HISTORY_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    historyStore.set(history);
}

function getContext(userId, config) {
    const history = loadHistory();
    const userHistory = sanitizeHistoryMessages(history[userId] || []);

    const systemMsg = {
        role: "system",
        content: `Name: ${config.aiName}\nBackstory: ${config.backstory}\nPersonality: ${config.personality}\nRules: ${config.rules}`
    };

    return [systemMsg, ...userHistory];
}

async function addHistory(userId, userContent, aiContent) {
    let history = loadHistory();
    if (!history[userId]) history[userId] = [];

    const textContent = normalizeContent(userContent);
    const textReply = normalizeContent(aiContent);

    if (textContent.trim()) {
        history[userId].push({ role: "user", content: textContent });
    }

    if (textReply.trim()) {
        history[userId].push({ role: "assistant", content: textReply });
    }

    history[userId] = sanitizeHistoryMessages(history[userId]);

    if (history[userId].length > 10) {
        history[userId] = history[userId].slice(history[userId].length - 10);
    }

    saveHistory(history);
}

module.exports = { normalizeContent, sanitizeHistoryMessages, sanitizeHistoryStore, loadHistory, saveHistory, getContext, addHistory };
