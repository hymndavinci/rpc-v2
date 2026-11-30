const fs = require('fs');
const path = require('path');
const { getStore } = require('../utils/jsonStore');

const DATA_DIR = path.join(__dirname, '..', 'data');
const LEGACY_STATUS_FILE = path.join(DATA_DIR, 'status.json');

const defaultData = {
    status: 'online',
    custom_status: '',
    emoji: ''
};

function normalizeAccountIndex(accountIndex) {
    const parsed = Number.parseInt(accountIndex, 10);
    return Number.isInteger(parsed) && parsed > 0 ? parsed : null;
}

function getStatusFile(accountIndex) {
    const normalized = normalizeAccountIndex(accountIndex);
    if (!normalized) return LEGACY_STATUS_FILE;
    return path.join(DATA_DIR, `status_${normalized}.json`);
}

function safeReadJson(file) {
    if (!fs.existsSync(file)) return null;
    try {
        return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (_) {
        return null;
    }
}

function sanitizeData(data = {}) {
    return {
        ...defaultData,
        ...data,
        status: ['online', 'idle', 'dnd', 'invisible'].includes(data.status) ? data.status : defaultData.status,
        custom_status: String(data.custom_status || data.text || '').slice(0, 128),
        emoji: String(data.emoji || '').slice(0, 128)
    };
}

// Cache in-memory + debounce flush via jsonStore (#21), satu store per file
// akun. sanitizeData dipakai sebagai normalize agar cache selalu valid.
function getStatusStore(accountIndex) {
    return getStore(getStatusFile(accountIndex), {
        defaultValue: () => ({ ...defaultData }),
        indent: 2,
        normalize: (data) => sanitizeData(data || {}),
    });
}

function loadData(accountIndex) {
    // hasFile() — bukan fs.existsSync — supaya loadData() sesaat setelah
    // saveData() (flush debounce belum menulis) tetap membaca cache store.
    if (getStatusStore(accountIndex).hasFile()) return getStatusStore(accountIndex).get();

    // Backward compatibility: old installs only have data/status.json.
    // It is used as seed only until the selected account saves its own status_N.json.
    const legacyData = safeReadJson(LEGACY_STATUS_FILE);
    if (legacyData) return sanitizeData(legacyData);

    return { ...defaultData };
}

function saveData(data, accountIndex) {
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

    const existing = loadData(accountIndex);
    const newData = sanitizeData({ ...existing, ...data });
    getStatusStore(accountIndex).set(newData);
}

function parseEmoji(text) {
    if (!text) return null;
    const customEmojiRegex = /<(a)?:(\w+):(\d+)>/;
    const match = text.match(customEmojiRegex);
    if (match) {
        return {
            name: match[2],
            id: match[3],
            animated: !!match[1]
        };
    }
    return {
        name: text,
        id: null,
        animated: false
    };
}

function getStatusActivity(data) {
    const safe = sanitizeData(data);
    if (!safe.custom_status && !safe.emoji) return null;

    const activity = {
        type: 'CUSTOM',
        name: 'Custom Status',
        state: safe.custom_status || ' ',
    };

    if (safe.emoji) {
        activity.emoji = parseEmoji(safe.emoji);
    }

    return activity;
}

module.exports = {
    loadData,
    saveData,
    getStatusActivity,
    getStatusFile
};
