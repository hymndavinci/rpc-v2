const fs = require('fs');
const path = require('path');
const { atomicWriteJson } = require('../utils/atomicJson');

const DATA_DIR = path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'autoreactions.json');

let config = {
    global: true,
    enabledServers: [], // Array of Guild IDs
    enabledChannels: [], // Array of Channel IDs
    textTriggers: {}, // { "trigger": ["emoji1", "emoji2"] }
    userTriggers: {}  // { "userId": ["emoji1"] }
};

function loadData() {
    if (!fs.existsSync(FILE)) return config;
    try {
        const data = JSON.parse(fs.readFileSync(FILE, 'utf8'));
        config = {
            global: data.global ?? true,
            enabledServers: data.enabledServers || [],
            enabledChannels: data.enabledChannels || [],
            textTriggers: data.textTriggers || {},
            userTriggers: data.userTriggers || {}
        };
        return config;
    } catch (e) { return config; }
}

function saveData(newConfig) {
    if (newConfig) config = newConfig;
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    atomicWriteJson(FILE, config, 2);
}

function isReactionEnabled(channelId, guildId) {
    if (config.enabledChannels.includes(channelId)) return true;
    if (guildId && config.enabledServers.includes(guildId)) return true;
    return config.global;
}

module.exports = {
    loadData,
    saveData,

    initialize: (client) => {
        console.log('[AutoReaction] Initializing...');
        loadData();

        if (client._autoReactionHandler) {
            client.off('messageCreate', client._autoReactionHandler);
        }

        client._autoReactionHandler = async (message) => {
            if ((message.author.bot && message.author.id !== client.user.id) || !message.guild) return;

            if (!isReactionEnabled(message.channel.id, message.guild.id)) return;

            try {
                if (config.userTriggers[message.author.id]) {
                    const emojis = config.userTriggers[message.author.id];
                    for (const emoji of emojis) {
                        try { await message.react(emoji); } catch (_) { }
                    }
                }

                const content = (message.content || '').toLowerCase();
                for (const trigger in config.textTriggers) {
                    if (content.includes(trigger.toLowerCase())) {
                        const emojis = config.textTriggers[trigger];
                        for (const emoji of emojis) {
                            try { await message.react(emoji); } catch (_) { }
                        }
                    }
                }
            } catch (e) {
                console.error('[AutoReaction] Error:', e);
            }
        };

        client.on('messageCreate', client._autoReactionHandler);
    }
};
