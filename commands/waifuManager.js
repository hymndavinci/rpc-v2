const { fetch } = require('undici');

// Image endpoints are restricted to general-safe categories only.
const NEKOS_BEST_SFW = {
    waifu:  'waifu',
    neko:   'neko',
    hug:    'hug',
    kiss:   'kiss',
    pat:    'pat',
    slap:   'slap',
    kill:   'punch',
};

const waifuManager = {
    initialize(client) {
        const commands = [
            { name: 'waifu', type: 'sfw' },
            { name: 'neko',  type: 'sfw' },
            { name: 'hug',   type: 'sfw' },
            { name: 'kiss',  type: 'sfw' },
            { name: 'pat',   type: 'sfw' },
            { name: 'slap',  type: 'sfw' },
            { name: 'kill',  type: 'sfw' },
        ];

        commands.forEach(cmd => {
            client.commands.set(cmd.name, {
                name: cmd.name,
                category: 'Fun',
                description: `Fun command: ${cmd.name}`,
                execute: async (message) => {
                    await message.channel.sendTyping().catch(() => {});
                    const url = await waifuManager.getSfw(cmd.name);
                    if (!url) return message.reply('Gagal mengambil gambar.');
                    return message.reply(url);
                }
            });
        });

        console.log(`[WaifuManager] Loaded ${commands.length} SFW commands`);
    },

    async getSfw(category) {
        const endpoint = NEKOS_BEST_SFW[category] || category;
        try {
            const res = await fetch(`https://nekos.best/api/v2/${endpoint}`);
            if (!res.ok) return null;
            const data = await res.json();
            return data?.results?.[0]?.url || null;
        } catch {
            return null;
        }
    }
};

module.exports = waifuManager;
