const OpenAI = require('openai');
const fs = require('fs');
const path = require('path');
const allowedManager = require('./allowedManager');
const { atomicWriteJson } = require('../utils/atomicJson');

const CONFIG_PATH = path.join(__dirname, '../data/ai_config.json');
const HISTORY_PATH = path.join(__dirname, '../data/chat_history.json');

// Initialize API
const openai = new OpenAI({
    apiKey: process.env.AI_API,
    baseURL: 'https://api.groq.com/openai/v1',
});

// Default Config
const DEFAULT_CONFIG = {
    global: false,
    enabledServers: [],
    enabledChannels: [],
    dmUsers: [],
    enabledGroups: [],
    enabledGroupsMention: [],
    freeWillChannels: [],
    aiName: "Hymn",
    backstory: "You are Hymn, a helpful and witty AI assistant.",
    personality: "Friendly, helpful, and sometimes sarcastic.",
    rules: "Keep responses concise. Do not ping @everyone.",
    modelType: "slow",
    bannedWords: ["age", "year old", "y/o", "birth"],
    disablePing: false,
    blockedUsers: []
};

function loadData() {
    try {
        if (!fs.existsSync(CONFIG_PATH)) {
            const dir = path.dirname(CONFIG_PATH);
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
            atomicWriteJson(CONFIG_PATH, DEFAULT_CONFIG, 4);
            return DEFAULT_CONFIG;
        }
        const raw = fs.readFileSync(CONFIG_PATH, 'utf8');
        if (!raw.trim()) throw new Error('Empty file');

        let data = JSON.parse(raw);
        data = { ...DEFAULT_CONFIG, ...data };

        return data;
    } catch (e) {
        console.error('[AI Manager] Failed to load config, using defaults:', e.message);
        return DEFAULT_CONFIG;
    }
}

function saveData(data) {
    try {
        const dir = path.dirname(CONFIG_PATH);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        const existing = loadData();
        const finalData = { ...existing, ...data };
        atomicWriteJson(CONFIG_PATH, finalData, 4);
    } catch (e) {
        console.error('[AI Manager] Failed to save config:', e);
    }
}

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

function loadHistory() {
    try {
        const dir = path.dirname(HISTORY_PATH);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });

        if (!fs.existsSync(HISTORY_PATH)) {
            atomicWriteJson(HISTORY_PATH, {}, 4);
            return {};
        }

        const raw = fs.readFileSync(HISTORY_PATH, 'utf8');
        if (!raw.trim()) return {};

        const history = JSON.parse(raw);

        for (const userId of Object.keys(history)) {
            if (!Array.isArray(history[userId])) {
                history[userId] = [];
                continue;
            }

            history[userId] = sanitizeHistoryMessages(history[userId]);
        }

        return history;
    } catch (e) {
        console.error('[AI Manager] Failed to load history, resetting memory:', e.message);
        return {};
    }
}

function saveHistory(history) {
    const dir = path.dirname(HISTORY_PATH);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    atomicWriteJson(HISTORY_PATH, history, 4);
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

    // Text model: fast/slow follows dashboard config.
    // Vision mode: force Llama 4 Scout because Llama 3.3 text model cannot read images.
    let modelName = "meta-llama/llama-4-scout-17b-16e-instruct";
    let temp = 0.7;
    let maxTokens = 4096;

    if (!imageUrl && config.modelType === "fast") {
        modelName = "llama-3.3-70b-versatile";
        temp = 0.6;
        maxTokens = 2048;
    }

    const currentMessage = buildCurrentUserMessage(userContent, imageUrl);
    messages.push(currentMessage);

    try {
        const completion = await openai.chat.completions.create({
            model: modelName,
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

        console.log(`\n[AI] Reply complete (Model: ${modelName}${imageUrl ? ', vision' : ''}).`);
        console.log(`[AI] Content preview: "${fullContent.substring(0, 200)}"`);

        if (fullContent.trim()) {
            const historyContent = imageUrl
                ? `${normalizeContent(userContent)}\n[Image: ${imageUrl}]`
                : normalizeContent(userContent);

            await addHistory(userId, historyContent, fullContent);
        }

        return fullContent || "AI tidak ngasih output.";

    } catch (error) {
        console.error("[AI] Error generating reply:", error);

        const msg = error?.error?.message || error?.message || '';

        if (imageUrl && /image|vision|content|messages/i.test(msg)) {
            return `Gagal baca gambar. Kemungkinan URL attachment Discord tidak bisa diakses model / model vision sedang nolak request. Coba upload gambar langsung, lalu reply gambar itu pakai .ai jelasin gambar ini.`;
        }

        return "what you mean?";
    }
}


function splitAIMessage(text, maxLength = 1900) {
    const clean = String(text || '').trim();
    if (!clean) return ['AI tidak ngasih output.'];

    const chunks = [];
    for (let i = 0; i < clean.length; i += maxLength) {
        chunks.push(clean.slice(i, i + maxLength));
    }

    return chunks;
}

async function safeSendAIChunks(message, content) {
    const chunks = Array.isArray(content)
        ? content.map(x => String(x || '').trim()).filter(Boolean)
        : splitAIMessage(content);

    if (!chunks.length) chunks.push('AI tidak ngasih output.');

    let first = true;

    for (const chunk of chunks) {
        try {
            if (first) {
                await message.reply({
                    content: chunk,
                    allowedMentions: { repliedUser: false }
                });
                first = false;
            } else {
                await message.channel.send({
                    content: chunk,
                    allowedMentions: { parse: [] }
                });
            }
        } catch (replyErr) {
            if (first) {
                try {
                    await message.channel.send({
                        content: chunk,
                        allowedMentions: { parse: [] }
                    });
                    first = false;
                    continue;
                } catch (sendErr) {
                    console.error('[AI] Failed sending reply:', sendErr.message);
                    break;
                }
            }

            console.error('[AI] Failed sending chunk:', replyErr.message);
            break;
        }
    }
}

// Initialization and Event Listening
function initialize(client) {
    console.log("[AI System] Initializing...");

    if (client._aiHandler) {
        client.off('messageCreate', client._aiHandler);
    }

    client._aiHandler = async (message) => {
        try {
            if (message.author.bot) return;
            if (!client.user || message.author.id === client.user.id) return;
            if (!process.env.AI_API) return;

            // SECURITY: AI auto-reply is owner/allowed-user only.
            // Without this, anyone mentioning the account in any server can trigger AI.
            if (!allowedManager.isAllowed(message.author.id)) return;

            const config = loadData();
            if (config.blockedUsers.includes(message.author.id)) return;

            const isDM = !message.guild;
            const isGroupDM = message.channel?.type === 'GROUP_DM' || (!message.guild && message.channel?.recipients?.size > 1);
            const isMentioned = message.mentions?.has?.(client.user);
            const channelId = message.channel.id;
            const guildId = message.guild?.id;

            let shouldReply = false;

            if (isDM && config.dmUsers.includes(message.author.id)) shouldReply = true;
            if (isGroupDM && config.enabledGroups.includes(channelId)) shouldReply = true;
            if (isGroupDM && config.enabledGroupsMention.includes(channelId) && isMentioned) shouldReply = true;
            if (config.global) shouldReply = true;
            if (guildId && config.enabledServers.includes(guildId)) shouldReply = true;
            if (config.enabledChannels.includes(channelId)) shouldReply = true;
            if (config.freeWillChannels.includes(channelId)) shouldReply = true;
            if (isMentioned) shouldReply = true;

            if (!shouldReply) return;

            const rawContent = message.content || '';
            const cleanContent = rawContent.replace(new RegExp(`<@!?${client.user.id}>`, 'g'), '').trim();
            if (!cleanContent && !message.attachments?.size) return;

            const imageAttachment = message.attachments?.find?.(a => a.contentType?.startsWith('image/'));
            const imageUrl = imageAttachment?.url || null;

            if (config.disablePing) {
                await message.channel.sendTyping?.();
            }

            const prompt = `(User: ${message.author.username}) ${cleanContent || 'Jelaskan gambar ini.'}`.trim();
            const reply = await generateReply(message.author.id, prompt, imageUrl);

            if (!reply) return;

            await safeSendAIChunks(message, reply);
        } catch (err) {
            console.error('[AI Handler Error]', err);
        }
    };

    client.on('messageCreate', client._aiHandler);
    console.log("[AI System] Ready.");
}

module.exports = {
    loadData,
    saveData,
    initialize,
    generateReply,
    addHistory
};
