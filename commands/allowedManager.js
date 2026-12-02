const path = require('path');
const { getStore } = require('../utils/jsonStore');

const ALLOWED_PATH = path.join(__dirname, '../data/allowed.json');

// Cache in-memory + debounce flush via jsonStore (#13 + #21).
// isAllowed() sudah memakai cache sebelumnya; migrasi ini menyatukan pola
// cache + antrean tulis dengan manager lain. get() mengembalikan clone,
// jadi pemanggil yang memutasi hasil loadData() lalu saveData() tetap aman.
const store = getStore(ALLOWED_PATH, {
    defaultValue: () => ({ allowedUsers: [] }),
    indent: 4,
    normalize: (data) => {
        if (!data || typeof data !== 'object') return { allowedUsers: [] };
        if (!Array.isArray(data.allowedUsers)) data.allowedUsers = [];
        return data;
    },
    onError: (e) => console.error('[Allowed Manager] Error loading data:', e),
});

function loadData() {
    return store.get();
}

function saveData(data) {
    store.set(data);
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
    // Pakai cache read-only — ga baca disk & ga deep-clone setiap pesan
    const data = typeof store.peek === 'function' ? store.peek() : store.get();
    return Array.isArray(data?.allowedUsers) && data.allowedUsers.includes(userId);
}

module.exports = {
    loadData,
    saveData,
    addAllowedUser,
    removeAllowedUser,
    isAllowed
};