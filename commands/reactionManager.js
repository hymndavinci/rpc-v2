const fs = require('fs');
const path = require('path');
const { getStore } = require('../utils/jsonStore');

const DATA_DIR = path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'autoreactions.json');

function normalizeConfig(data) {
    const d = data || {};
    return {
        global: d.global ?? true,
        enabledServers: Array.isArray(d.enabledServers) ? d.enabledServers : [],
        enabledChannels: Array.isArray(d.enabledChannels) ? d.enabledChannels : [],
        textTriggers: d.textTriggers && typeof d.textTriggers === 'object' ? d.textTriggers : {},
        userTriggers: d.userTriggers && typeof d.userTriggers === 'object' ? d.userTriggers : {},
    };
}

// Cache in-memory + debounce flush via jsonStore (#21). Variabel `config`
// dipertahankan karena handler messageCreate membaca langsung dari sana.
const store = getStore(FILE, {
    defaultValue: () => normalizeConfig({}),
    indent: 2,
    normalize: normalizeConfig,
});

let config = normalizeConfig({});

function loadData() {
    config = store.get();
    return config;
}

function saveData(newConfig) {
    if (newConfig) config = normalizeConfig(newConfig);
    if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
    store.set(config);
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
            if (!message.author) return;
            if ((message.author.bot && message.author.id !== client.user?.id) || !message.guild) return;

            if (!isReactionEnabled(message.channel.id, message.guild.id)) return;

            try {
                if (Object.hasOwn(config.userTriggers, message.author.id)) {
                    const emojis = config.userTriggers[message.author.id];
                    if (Array.isArray(emojis)) {
                        for (const emoji of emojis) {
                            try { await message.react(emoji); } catch (_) { }
                        }
                    }
                }

                const content = (message.content || '').toLowerCase();
                for (const trigger of Object.keys(config.textTriggers)) {
                    if (content.includes(trigger.toLowerCase())) {
                        const emojis = config.textTriggers[trigger];
                        if (!Array.isArray(emojis)) continue;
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
