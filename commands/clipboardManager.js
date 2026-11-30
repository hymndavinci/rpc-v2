const fs = require('fs');
const path = require('path');
const { getStore } = require('../utils/jsonStore');

const dataPath = path.join(__dirname, '..', 'data', 'clipboard.json');

// Ensure data directory exists
const dataDir = path.dirname(dataPath);
if (!fs.existsSync(dataDir)) {
    fs.mkdirSync(dataDir, { recursive: true });
}

// Cache in-memory + debounce flush via jsonStore (#21).
const store = getStore(dataPath, {
    defaultValue: () => ({ triggers: {} }),
    indent: 2,
    normalize: (data) => {
        if (!data || typeof data !== 'object') return { triggers: {} };
        if (!data.triggers || typeof data.triggers !== 'object') data.triggers = {};
        return data;
    },
});

function loadData() {
    return store.get();
}

function saveData(data) {
    store.set(data);
}

function addTrigger(trigger, response) {
    const data = loadData();
    data.triggers[trigger] = response;
    saveData(data);
}

function removeTrigger(trigger) {
    const data = loadData();
    if (Object.hasOwn(data.triggers, trigger)) {
        delete data.triggers[trigger];
        saveData(data);
    }
}

function getResponse(trigger) {
    const data = loadData();
    return Object.hasOwn(data.triggers, trigger) ? data.triggers[trigger] : null;
}

module.exports = {
    loadData,
    saveData,
    addTrigger,
    removeTrigger,
    getResponse
};
