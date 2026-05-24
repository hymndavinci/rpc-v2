const fs = require('fs');
const path = require('path');
const { atomicWriteJson } = require('../utils/atomicJson');

const ALLOWED_PATH = path.join(__dirname, '../data/allowed.json');

// In-memory cache — baca disk sekali aja, update cache kalau ada perubahan
let _cache = null;

function loadData() {
    if (_cache) return _cache;
    try {
        if (!fs.existsSync(ALLOWED_PATH)) {
            const dir = path.dirname(ALLOWED_PATH);
            if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
            const defaultData = { allowedUsers: [] };
            atomicWriteJson(ALLOWED_PATH, defaultData, 4);
            _cache = defaultData;
            return _cache;
        }
        const data = JSON.parse(fs.readFileSync(ALLOWED_PATH, 'utf8'));
        if (!data.allowedUsers) data.allowedUsers = [];
        _cache = data;
        return _cache;
    } catch (e) {
        console.error('[Allowed Manager] Error loading data:', e);
        _cache = { allowedUsers: [] };
        return _cache;
    }
}

function saveData(data) {
    try {
        const dir = path.dirname(ALLOWED_PATH);
        if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
        atomicWriteJson(ALLOWED_PATH, data, 4);
        _cache = data; // update cache setelah save
    } catch (e) {
        console.error('[Allowed Manager] Error saving data:', e);
    }
}

function addAllowedUser(userId) {
    const data = loadData();
    if (!data.allowedUsers.includes(userId)) {
        data.allowedUsers.push(userId);
        saveData(data);
        return true;
    }
    return false;
}

function removeAllowedUser(userId) {
    const data = loadData();
    if (data.allowedUsers.includes(userId)) {
        data.allowedUsers = data.allowedUsers.filter(id => id !== userId);
        saveData(data);
        return true;
    }
    return false;
}

function isAllowed(userId) {
    // Pakai cache — ga baca disk sama sekali
    return loadData().allowedUsers.includes(userId);
}

module.exports = {
    loadData,
    saveData,
    addAllowedUser,
    removeAllowedUser,
    isAllowed
};