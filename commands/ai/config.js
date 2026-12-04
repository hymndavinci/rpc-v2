// Dipindah verbatim dari commands/aiManager.js (#26c).
const fs = require('fs');
const path = require('path');
const { getStore } = require('../../utils/jsonStore');

const CONFIG_PATH = path.join(__dirname, '../../data/ai_config.json');

// Default Config
const DEFAULT_CONFIG = {
    global: false,
    enabledServers: [],
    enabledChannels: [],
    dmUsers: [],
    enabledGroups: [],
    enabledGroupsMention: [],
    freeWillChannels: [],
    aiName: "bunnyjellycat",
    backstory: "You are bunnyjellycat, a helpful and witty AI assistant.",
    personality: "Friendly, helpful, and sometimes sarcastic.",
    rules: "Keep responses concise. Do not ping @everyone.",
    modelType: "slow",
    bannedWords: ["age", "year old", "y/o", "birth"],
    disablePing: false,
    blockedUsers: []
};

// Cache in-memory + debounce flush via jsonStore (#21). Config dibaca di
// tiap pesan yang masuk (handler AI), history di tiap generateReply —
// keduanya tidak lagi membaca+mem-parse disk per pesan.
const configStore = getStore(CONFIG_PATH, {
    defaultValue: () => ({ ...DEFAULT_CONFIG }),
    indent: 4,
    normalize: (data) => ({ ...DEFAULT_CONFIG, ...(data || {}) }),
    onError: (e) => console.error('[AI Manager] Failed to load config, using defaults:', e.message),
});

function loadData() {
    return configStore.get();
}

function saveData(data) {
    try {
        const dir = path.dirname(CONFIG_PATH);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        configStore.set(data);
    } catch (e) {
        console.error('[AI Manager] Failed to save config:', e);
    }
}

module.exports = { DEFAULT_CONFIG, loadData, saveData };
