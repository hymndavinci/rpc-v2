// Dipindah verbatim dari dashboard/commands.routes.js (#26b).

module.exports = (app, _ctx = {}) => {
    // Auto Reaction API
    app.get('/api/reaction', (req, res) => {
        const reactionManager = require('../../commands/reactionManager');
        const data = reactionManager.loadData();
    
        // Enrich Servers
        const enrichedServers = (data.enabledServers || []).map(id => {
            const g = req.client.guilds.cache.get(id);
            return {
                id,
                name: g ? g.name : `Unknown Server`,
                icon: g ? g.iconURL({ dynamic: true }) : 'https://cdn.discordapp.com/embed/avatars/0.png'
            };
        });
    
        // Enrich Channels
        const enrichedChannels = (data.enabledChannels || []).map(id => {
            const c = req.client.channels.cache.get(id);
            return {
                id,
                name: c ? c.name : `Unknown Channel`,
                guildName: c?.guild ? c.guild.name : 'Unknown Server',
                guildIcon: c?.guild ? c.guild.iconURL({ dynamic: true }) : 'https://cdn.discordapp.com/embed/avatars/0.png'
            };
        });
    
        res.json({ ...data, enrichedServers, enrichedChannels });
    });
    
    function isValidTriggerMap(obj) {
        if (!obj || typeof obj !== 'object' || Array.isArray(obj)) return false;
        for (const [key, val] of Object.entries(obj)) {
            if (key === '__proto__' || key === 'constructor' || key === 'prototype') return false;
            if (!Array.isArray(val) || !val.every((item) => typeof item === 'string')) return false;
        }
        return true;
    }

    app.post('/api/reaction', (req, res) => {
        const reactionManager = require('../../commands/reactionManager');
        const body = req.body;
        if (!body || typeof body !== 'object' || Array.isArray(body)) {
            return res.status(400).json({ success: false, error: 'Invalid payload.' });
        }
        const hasKnownKey =
            typeof body.global === 'boolean' ||
            Array.isArray(body.enabledServers) ||
            Array.isArray(body.enabledChannels) ||
            (body.textTriggers && typeof body.textTriggers === 'object' && !Array.isArray(body.textTriggers)) ||
            (body.userTriggers && typeof body.userTriggers === 'object' && !Array.isArray(body.userTriggers));
        if (!hasKnownKey) {
            return res.status(400).json({ success: false, error: 'Invalid reaction config payload.' });
        }
        if (body.enabledServers !== undefined && (!Array.isArray(body.enabledServers) || !body.enabledServers.every((id) => typeof id === 'string'))) {
            return res.status(400).json({ success: false, error: 'enabledServers must be an array of strings.' });
        }
        if (body.enabledChannels !== undefined && (!Array.isArray(body.enabledChannels) || !body.enabledChannels.every((id) => typeof id === 'string'))) {
            return res.status(400).json({ success: false, error: 'enabledChannels must be an array of strings.' });
        }
        if (body.textTriggers !== undefined && !isValidTriggerMap(body.textTriggers)) {
            return res.status(400).json({ success: false, error: 'textTriggers values must be arrays of strings.' });
        }
        if (body.userTriggers !== undefined && !isValidTriggerMap(body.userTriggers)) {
            return res.status(400).json({ success: false, error: 'userTriggers values must be arrays of strings.' });
        }
        // Merge di atas config eksisting — payload parsial tidak boleh menghapus
        // seluruh konfigurasi autoreaction.
        const current = reactionManager.loadData();
        const merged = { ...current };
        if (typeof body.global === 'boolean') merged.global = body.global;
        if (Array.isArray(body.enabledServers)) merged.enabledServers = body.enabledServers;
        if (Array.isArray(body.enabledChannels)) merged.enabledChannels = body.enabledChannels;
        if (body.textTriggers && typeof body.textTriggers === 'object' && !Array.isArray(body.textTriggers)) {
            merged.textTriggers = body.textTriggers;
        }
        if (body.userTriggers && typeof body.userTriggers === 'object' && !Array.isArray(body.userTriggers)) {
            merged.userTriggers = body.userTriggers;
        }
        reactionManager.saveData(merged);
        res.json({ success: true });
    });
};
