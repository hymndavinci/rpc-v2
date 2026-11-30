// Dipindah verbatim dari dashboard/commands.routes.js (#26b).

module.exports = (app, ctx = {}) => {
    app.get('/api/welcomer', async (req, res) => {
        try {
            const welcomerManager = require('../../commands/welcomerManager');
            const data = welcomerManager.loadData();
            const setups = data.welcomeSetups || {};
    
            // Enrich server info
            const enrichedList = [];
            for (const [guildId, val] of Object.entries(setups)) {
                const guild = req.client.guilds.cache.get(guildId);
                let channelName = "Unknown Channel";
                if (guild) {
                    const c = guild.channels.cache.get(val.channelId);
                    if (c) channelName = c.name;
                }
    
                enrichedList.push({
                    guildId,
                    guildName: guild ? guild.name : `Server ${guildId}`,
                    icon: guild && guild.iconURL() ? guild.iconURL({ dynamic: true }) : 'https://cdn.discordapp.com/embed/avatars/0.png',
                    channelId: val.channelId,
                    channelName: channelName,
                    template: val.template,
                    background: val.background,
                    textcolor: val.textcolor,
                    welcomeType: val.welcomeType || 'card',
                    textMessage: val.textMessage || 'hey {user} welcome to the {server} you are {count} member',
                    cardMessage: val.cardMessage || 'WELCOME TO {server}\n{user}\nMember #{count}'
                });
            }
            const config = data.config || { textcolor: 'white', welcomeType: 'card', textMessage: 'hey {user} welcome to the {server} you are {count} member', cardMessage: 'WELCOME TO {server}\n{user}\nMember #{count}' };
            res.json({ setups: enrichedList, config });
        } catch (e) {
            res.status(500).json({ success: false, error: e.message });
        }
    });
    
    app.post('/api/welcomer', (req, res) => {
        const welcomerManager = require('../../commands/welcomerManager');
        const { action, guildId, channelId, template, background, textcolor, welcomeType, textMessage, cardMessage } = req.body;
    
        try {
            if (action === 'add') {
                welcomerManager.addSetup(guildId, channelId, template, background, textcolor, welcomeType, textMessage, cardMessage);
            } else if (action === 'remove') {
                welcomerManager.removeSetup(guildId);
            } else if (action === 'saveConfig') {
                const data = welcomerManager.loadData();
                data.config = { textcolor, welcomeType, textMessage, cardMessage };
    
                // Update all existing setups automatically
                if (!data.welcomeSetups) data.welcomeSetups = {};
                for (let gid of Object.keys(data.welcomeSetups)) {
                    data.welcomeSetups[gid].textcolor = textcolor;
                    data.welcomeSetups[gid].welcomeType = welcomeType;
                    data.welcomeSetups[gid].textMessage = textMessage;
                    data.welcomeSetups[gid].cardMessage = cardMessage;
                }
                welcomerManager.saveData(data);
            }
            res.json({ success: true });
        } catch (e) {
            res.status(500).json({ error: e.message });
        }
    });
};
