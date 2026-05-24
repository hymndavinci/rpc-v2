const fs = require('fs');
const path = require('path');
const { atomicWriteJson } = require('../utils/atomicJson');

const dataFile = path.join(__dirname, '../data/welcomer.json');

function loadData() {
    if (!fs.existsSync(dataFile)) {
        atomicWriteJson(dataFile, { welcomeSetups: {} }, 2);
    }
    const data = JSON.parse(fs.readFileSync(dataFile, 'utf8'));
    if (!data.welcomeSetups) {
        data.welcomeSetups = {};
        saveData(data);
    }
    return data;
}

function saveData(data) {
    atomicWriteJson(dataFile, data, 2);
}

function addSetup(guildId, channelId, template, background, textcolor, welcomeType = 'card', textMessage, cardMessage) {
    const data = loadData();
    data.welcomeSetups[guildId] = { channelId, template, background, textcolor, welcomeType, textMessage, cardMessage };
    saveData(data);
}

function removeSetup(guildId) {
    const data = loadData();
    if (data.welcomeSetups[guildId]) {
        delete data.welcomeSetups[guildId];
        saveData(data);
    }
}

function getSetup(guildId) {
    const data = loadData();
    return data.welcomeSetups[guildId];
}

module.exports = { loadData, saveData, addSetup, removeSetup, getSetup };
