// Dipindah verbatim dari dashboard/commands.routes.js (#26b).

module.exports = (app, _ctx = {}) => {
    // --- AI Chat Routes ---
    app.get('/api/ai', (req, res) => {
        const aiManager = require('../../commands/aiManager');
        const data = aiManager.loadData();
    
        // Enrich Data for UI (Server/Channel/User names)
        // Similar to Reaction, we want to show nice lists
    
        const enrichedServers = (data.enabledServers || []).map(id => {
            const g = req.client.guilds.cache.get(id);
            return { id, name: g ? g.name : 'Unknown Server', icon: g ? g.iconURL({ dynamic: true }) : 'https://cdn.discordapp.com/embed/avatars/0.png' };
        });
        const enrichedChannels = (data.enabledChannels || []).map(id => {
            const c = req.client.channels.cache.get(id);
            return { id, name: c ? c.name : 'Unknown Channel', guildName: c?.guild?.name || 'Unknown', guildIcon: c?.guild?.iconURL({ dynamic: true }) || 'https://cdn.discordapp.com/embed/avatars/0.png' };
        });
        const enrichedGroupsAlways = (data.enabledGroups || []).map(id => {
            const c = req.client.channels.cache.get(id);
            let name = c ? c.name : 'Unknown Channel/Group';
            if (c && !name && c.recipients) name = c.recipients.map(u => u.username).join(', ');
            return { id, name, mode: 'always' };
        });
        const enrichedGroupsMention = (data.enabledGroupsMention || []).map(id => {
            const c = req.client.channels.cache.get(id);
            let name = c ? c.name : 'Unknown Channel/Group';
            if (c && !name && c.recipients) name = c.recipients.map(u => u.username).join(', ');
            return { id, name, mode: 'mention' };
        });
        const enrichedGroups = [...enrichedGroupsAlways, ...enrichedGroupsMention];
    
        const enrichedFreeWill = (data.freeWillChannels || []).map(item => {
            const id = typeof item === 'object' ? item.id : item;
            const delay = typeof item === 'object' ? item.delay : 0;
            const c = req.client.channels.cache.get(id);
            return { id, delay, name: c ? c.name : 'Unknown Channel', guildName: c?.guild?.name || 'Unknown', guildIcon: c?.guild?.iconURL({ dynamic: true }) || 'https://cdn.discordapp.com/embed/avatars/0.png' };
        });
        const enrichedUsers = (data.dmUsers || []).map(id => {
            const u = req.client.users.cache.get(id); // Users might not be cached if not seen?
            // Selfbots usually have large cache if they are in servers.
            return { id, username: u ? u.username : 'Unknown User', avatar: u ? u.displayAvatarURL({ dynamic: true }) : 'https://cdn.discordapp.com/embed/avatars/0.png' };
        });
    
        const enrichedBlockedUsers = (data.blockedUsers || []).map(id => {
            const u = req.client.users.cache.get(id);
            return { id, username: u ? u.username : 'Unknown User', avatar: u ? u.displayAvatarURL({ dynamic: true }) : 'https://cdn.discordapp.com/embed/avatars/0.png' };
        });
    
        res.json({ ...data, enrichedServers, enrichedChannels, enrichedGroups, enrichedFreeWill, enrichedUsers, enrichedBlockedUsers });
    });
    
    app.post('/api/ai', (req, res) => {
        const aiManager = require('../../commands/aiManager');
        const body = req.body;
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
            return res.status(400).json({ success: false, error: 'Invalid payload.' });
        }

        const boolKeys = ['global', 'disablePing'];
        const arrayKeys = [
            'enabledServers',
            'enabledChannels',
            'dmUsers',
            'enabledGroups',
            'enabledGroupsMention',
            'freeWillChannels',
            'bannedWords',
            'blockedUsers',
        ];
        const stringKeys = ['aiName', 'backstory', 'personality', 'rules', 'modelType'];

        const updates = {};
        let hasKnownKey = false;

        for (const k of boolKeys) {
            if (typeof body[k] === 'boolean') {
                updates[k] = body[k];
                hasKnownKey = true;
            }
        }
        for (const k of arrayKeys) {
            if (Array.isArray(body[k])) {
                updates[k] = body[k];
                hasKnownKey = true;
            }
        }
        for (const k of stringKeys) {
            if (typeof body[k] === 'string') {
                updates[k] = body[k];
                hasKnownKey = true;
            }
        }

        if (!hasKnownKey) {
            return res.status(400).json({ success: false, error: 'Invalid AI config payload.' });
        }

        const current = aiManager.loadData();
        aiManager.saveData({ ...current, ...updates });
        res.json({ success: true });
    });
};
