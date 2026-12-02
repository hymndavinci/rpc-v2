const fs = require('fs');
const path = require('path');
const { getStore } = require('../utils/jsonStore');

const DATA_DIR = path.join(__dirname, '..', 'data');
const LEGACY_STATUS_FILE = path.join(DATA_DIR, 'status.json');

const ALLOWED_DEVICES = ['desktop', 'mobile', 'vr'];

const DEVICE_WS_PROFILES = Object.freeze({
    desktop: Object.freeze({ os: 'Windows', browser: 'Discord Client' }),
    mobile: Object.freeze({ os: 'Android', browser: 'Discord Android', device: 'Discord Android' }),
    vr: Object.freeze({ os: 'android', browser: 'Discord VR', device: 'Discord VR' }),
});

const DESKTOP_ONLY_WS_KEYS = [
    'os_version',
    'os_arch',
    'app_arch',
    'browser_user_agent',
    'browser_version',
    'os_sdk_version',
    'native_build_number',
    'client_version',
];

const defaultData = {
    status: 'online',
    custom_status: '',
    emoji: '',
    device: 'desktop'
};

function normalizeDevice(value) {
    const raw = String(value || '').trim().toLowerCase();
    return ALLOWED_DEVICES.includes(raw) ? raw : defaultData.device;
}

function getDeviceWsProperties(device) {
    const normalized = normalizeDevice(device);
    return { ...DEVICE_WS_PROFILES[normalized] };
}

function applyClientDeviceProperties(client, device, options = {}) {
    const normalized = normalizeDevice(device);
    const profile = getDeviceWsProperties(normalized);
    const reconnect = Boolean(options.reconnect);

    if (!client || typeof client !== 'object') {
        return { device: normalized, changed: false, reconnecting: false };
    }

    if (!client.options) client.options = {};
    if (!client.options.ws) client.options.ws = {};
    if (!client.options.ws.properties || typeof client.options.ws.properties !== 'object') {
        client.options.ws.properties = {};
    }

    const props = client.options.ws.properties;
    const prevOs = props.os;
    const prevBrowser = props.browser;
    const prevDevice = props.device;

    props.os = profile.os;
    props.browser = profile.browser;
    if (profile.device) {
        props.device = profile.device;
        for (const key of DESKTOP_ONLY_WS_KEYS) {
            delete props[key];
        }
    } else {
        delete props.device;
    }

    const changed = prevOs !== props.os || prevBrowser !== props.browser || prevDevice !== props.device;
    let reconnecting = false;

    if (reconnect && changed && client.ws && client.ws.shards && typeof client.ws.shards.values === 'function') {
        for (const shard of client.ws.shards.values()) {
            if (shard && typeof shard.destroy === 'function') {
                shard.destroy({ closeCode: 4000, reset: true });
                reconnecting = true;
            }
        }
    }

    return { device: normalized, changed, reconnecting };
}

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
        emoji: String(data.emoji || '').slice(0, 128),
        device: normalizeDevice(data.device)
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
    ALLOWED_DEVICES,
    DEVICE_WS_PROFILES,
    normalizeDevice,
    getDeviceWsProperties,
    applyClientDeviceProperties,
    loadData,
    saveData,
    getStatusActivity,
    getStatusFile
};
